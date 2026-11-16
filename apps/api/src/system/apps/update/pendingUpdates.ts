import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { SystemLogVariant } from '../../systemLogMessages/SystemLogMessageError.js';
import type { IPullDecision, PullNoteKey } from './pullDecision.js';
import AppError from '../AppError.js';
import Semver from 'semver';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import { readManifestFromImage } from '../package/installationSource.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { consoleLog, consoleWarn } from '../../utils/helper.js';
import { decidePull } from './pullDecision.js';
import { announceAppState } from '../live/appState.js';
import { reconcileApps } from '../registration/reconcile.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Is there a newer version? — asked of one app, of all of them, and of the list badge.
 *
 * Three questions that look alike and are not. Reading the manifest of the image as it lies on this
 * host is cheap and commits to nothing; pulling first is discovery and changes what the host holds;
 * arming a consent is the operator's review. Only the first two live here — and discovery asks the
 * registry whether a tag moved before it pulls. The sweep announces an app with `app:state` only
 * when a pulled image changed its pending update. A registry that cannot be asked means a pull every
 * hour, and a pull that brought nothing new must not reload every open browser.
 */

/**
 * Which installed apps have a newer version waiting — one answer for the whole list.
 *
 * The external half is an in-memory compare; the managed half reads the image manifest as it
 * lies on this host (no pull — discovery is {@link checkAllForUpdates}' or the operator's
 * move). Cached briefly because the list polls, and a manifest read per app per poll adds
 * up. An app whose image cannot be read right now simply reports nothing.
 */
export async function getPendingUpdates(service: AppService): Promise<{ updates: Array<{ appHid: string; version: string }>; checkedAt: number }> {
    const CACHE_TTL_MS = 60_000;
    if (service.pendingUpdateState.cache && Date.now() - service.pendingUpdateState.cache.at < CACHE_TTL_MS) {
        return { updates: service.pendingUpdateState.cache.updates, checkedAt: service.pendingUpdateState.cache.at };
    }

    const generation = service.pendingUpdateState.generation;
    const updates: Array<{ appHid: string; version: string }> = [];
    for (const app of [...service.allApps]) {
        if (!app.values.installed) {
            continue;
        }
        try {
            const pending = await getPendingUpdate(service, app._hid.toString());
            if (pending) {
                updates.push({ appHid: app._hid.toString(), version: pending.version });
            }
        } catch {
            // unreadable right now — the badge simply stays off for this one
        }
    }

    // Cache only when nothing invalidated while this was computing: a slow recompute that
    // started before an update finished must not re-cache the pre-change answer over it.
    if (generation === service.pendingUpdateState.generation) {
        service.pendingUpdateState.cache = { at: Date.now(), updates };
    }
    return { updates, checkedAt: Date.now() };
}


/**
 * The discovery sweep: ask every installed managed app's registry whether the image's tag moved,
 * pull the images that did, then refresh the pending answer.
 *
 * Asking is one manifest HEAD, which Docker Hub does not count as a pull, so an unchanged tag costs
 * none of the pull allowance. An image whose registry cannot be asked is pulled — see
 * `pullDecision.ts`. Per-app failures are logged and never take the sweep down: a registry being
 * unreachable is a fact to note, not a reason to stop asking about the others.
 */
export async function checkAllForUpdates(service: AppService): Promise<void> {
    const heard: ISweepHearing = { raised: new Map(), answered: new Set() };
    const pulled: Array<string> = [];
    const pendingBefore = pendingVersions((await getPendingUpdates(service)).updates);
    for (const app of [...service.allApps]) {
        if (!app.values.managed || !app.values.installed || !app.values.image) {
            continue;
        }
        const appHid = app._hid.toString();
        // Never move the tag under a running install or update: the candidate and the swap
        // re-resolve it at container-run time, and a sweep landing inside that window would
        // boot bytes nobody reviewed — or fail the update late with half of it applied.
        if (service.isRunning(appHid)) {
            continue;
        }
        const image = String(app.values.image);
        const decision = await decidePull(service.containerRuntime, image);
        noteOnce(service, heard, app, image, decision);
        // Asked again: the registry took a moment to answer, and a run may have started meanwhile.
        if (!decision.pull || service.isRunning(appHid)) {
            continue;
        }
        try {
            await service.containerRuntime.pull(image);
            pulled.push(appHid);
        } catch (e) {
            consoleWarn(`Update check: pulling ${image} failed — ${errorMessage(e)}`);
        }
    }
    settleNotes(service, heard);

    service.forgetPendingUpdates();
    const pendingAfter = pendingVersions((await getPendingUpdates(service)).updates);
    for (const appHid of pulled) {
        if (pendingBefore.get(appHid) !== pendingAfter.get(appHid)) {
            announceAppState(appHid);
        }
    }

    // The reconcile's retry ride: whatever boot could not converge (registry down, daemon
    // still starting) gets another chance every sweep. In-sync apps cost three local
    // reads and no pull.
    await reconcileApps(service).catch(() => undefined);
}


/** The pending version per app hid, to see which apps a sweep changed. */
function pendingVersions(updates: Array<{ appHid: string; version: string }>): Map<string, string> {
    return new Map(updates.map((update) => [update.appHid, update.version]));
}


/** What one sweep heard, by subject (`registry:<host>`, `image:<ref>`) — settled once it is over. */
interface ISweepHearing {
    /** The conditions the sweep ran into; the last one heard per subject. */
    raised: Map<string, PullNoteKey>;
    /** The subjects the registry answered for — their earlier condition is over, unless raised again. */
    answered: Set<string>;
}

/**
 * Report what the registry said about one image — once, when the condition starts.
 *
 * The sweep runs hourly, and the same warning every hour buries the log it is meant to be found
 * in. A condition of the whole registry (unreachable, rate-limited) is remembered per registry, so
 * ten images on one unreachable host make one line; one image's own (gone, refused) per image. Any
 * answer from the registry ends what kept it from answering — a digest, and an image's own 404 or
 * refusal alike — and an image's quiet answer ends its own condition, so a recurrence is reported
 * again. What ends is only settled once the sweep is over ({@link settleNotes}): a condition
 * another image of the same registry still runs into in this very sweep outlives a neighbour's
 * answer, or one quiet image would clear every hour what the next one then reports again.
 */
function noteOnce(service: AppService, heard: ISweepHearing, app: App, image: string, decision: IPullDecision): void {
    const imageSubject = `image:${image}`;
    const registrySubject = decision.registry ? `registry:${decision.registry}` : undefined;
    const { note } = decision;

    if (!note) {
        heard.answered.add(imageSubject);
    }
    // The registry answered — whatever kept it from answering before is over.
    if (registrySubject && note?.scope !== 'registry') {
        heard.answered.add(registrySubject);
    }
    if (!note) {
        return;
    }

    const subject = note.scope === 'registry' && registrySubject ? registrySubject : imageSubject;
    // Known already: from an earlier image of this sweep, or else from the sweeps before.
    const known = heard.raised.get(subject) ?? service.pendingUpdateState.sweepNotes.get(subject);
    heard.raised.set(subject, note.key);
    if (known === note.key) {
        return;
    }
    sweepLog(note.variant, `Update check of "${app.name}": ${note.message}`);
}

/** Remember what the sweep ran into, and forget what it saw end without running into it again. */
function settleNotes(service: AppService, heard: ISweepHearing): void {
    for (const subject of heard.answered) {
        if (!heard.raised.has(subject)) {
            service.pendingUpdateState.sweepNotes.delete(subject);
        }
    }
    for (const [subject, key] of heard.raised) {
        service.pendingUpdateState.sweepNotes.set(subject, key);
    }
}

/**
 * The sweep speaks through the system log, like the reconcile it rides on — nobody watches the
 * console of an hourly background job. Pull failures stay on the console: the registry note is the
 * signal, and a pull failing every hour would only repeat it.
 */
function sweepLog(variant: SystemLogVariant, message: string): void {
    (variant === 'warning' ? consoleWarn : consoleLog)(message);
    try {
        SystemLogMessageService.getInstance().log({
            message,
            variant,
            source: 'server',
            category: 'administration',
            readableOnUi: false,
            details: 'app update check',
        });
    } catch {
        // Logging is bookkeeping.
    }
}


/**
 * A newer version waiting to be installed.
 *
 * The comparison is what the *package* says against what the configuration is at. For a managed
 * app the package is the image on this host, read without running it — so the version is
 * known before the new code has executed, which is the difference between offering an operator a
 * decision and telling them what already happened. For an app the core does not run, the
 * package is whatever registered, and its version is what it reported.
 *
 * A version equal to the installed one is not an update. Pulling a moving tag is how an operator
 * *asks* whether there is one, and the common answer is "you already have this" — offering that
 * as an update would re-apply the configuration and write a version the migrations never ran for.
 *
 * Neither is a lower one: migrations only run forwards, so a downgrade offered as an "update"
 * would rewrite the configuration to an older shape while every migration in between stays
 * applied. When either version is outside semver there is no order to compare by, and plain
 * inequality is all that is left — for those apps an update is any different version.
 */
export async function getPendingUpdate(service: AppService, appHid: string): Promise<{ version: string } | undefined> {
    const app = service.requireAppById(appHid);
    const installed = service.installedVersionOf(app);

    const available = app.values.managed && app.values.image
        ? await packagedVersion(service, String(app.values.image))
        : String(app.values.version ?? '');

    if (!available || !installed) {
        return undefined;
    }

    const newer = Semver.valid(available) && Semver.valid(installed)
        ? Semver.gt(available, installed)
        : available !== installed;

    return newer ? { version: available } : undefined;
}


/** What the image on this host says its version is, or nothing if it cannot be read. */
export async function packagedVersion(service: AppService, image: string): Promise<string> {
    return await readManifestFromImage(service.containerRuntime, image)
        .then((manifest) => manifest.version)
        .catch(() => '');
}


/**
 * Fetch the image again and report whether it brings a newer version.
 *
 * This is the "check for updates" button, and it is now the whole of it: pull, then read the
 * manifest of what arrived. Nothing is started, so asking the question costs the operator
 * nothing and commits them to nothing — which is what it should have cost all along.
 *
 * It always pulls: this is the operator's way past the sweep's registry check, for a registry
 * that answers a HEAD differently from a pull, or a tag that moved while the sweep held back.
 *
 * An explicit `image` moves the app to a different reference (another tag, another
 * registry). That is a decision about what this app *should* be, so it is recorded straight
 * away; the container keeps running what it runs until the update is actually performed.
 */
export async function checkForUpdate(service: AppService, appHid: string, image?: string): Promise<{ version: string } | undefined> {
    const app = service.requireAppById(appHid);
    if (!app.values.managed) {
        throw new AppError('badData', 'Only an app whose container the core runs can be updated this way.');
    }

    const reference = image ?? String(app.values.image ?? '');
    if (!reference) {
        throw new AppError('badData', 'The app has no image reference to update from.');
    }

    await service.containerRuntime.pull(reference);

    // A new reference is recorded only once what arrived has proven to be THIS app: the
    // manifest must name the same identity. Recording first meant one typo'd tag re-pointed
    // the record at a stranger — or at nothing — with the update flow chasing it from then on.
    if (image && image !== String(app.values.image ?? '')) {
        const manifest = await readManifestFromImage(service.containerRuntime, image);
        if (String(manifest.hid) !== app._hid.toString()) {
            throw new AppError(
                'badData',
                `${image} is a different app ("${manifest.label}") — the record keeps pointing at its current image.`,
            );
        }
        await service.writeApp(app, { image });
    }

    // The pull may have brought a new manifest — the list's aggregate answer is stale now.
    service.forgetPendingUpdates();

    return getPendingUpdate(service, appHid);
}
