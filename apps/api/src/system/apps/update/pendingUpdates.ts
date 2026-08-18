import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import Semver from 'semver';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import { readManifestFromImage } from '../package/installationSource.js';
import { consoleWarn } from '../../utils/helper.js';

/**
 * @file Is there a newer version? — asked of one app, of all of them, and of the list badge.
 *
 * Three questions that look alike and are not. Reading the manifest of the image as it lies on this
 * host is cheap and commits to nothing; pulling first is discovery and changes what the host holds;
 * arming a consent is the operator's review. Only the first two live here.
 */

import { reconcileApps } from '../registration/reconcile.js';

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
    if (service.pendingUpdatesCache && Date.now() - service.pendingUpdatesCache.at < CACHE_TTL_MS) {
        return { updates: service.pendingUpdatesCache.updates, checkedAt: service.pendingUpdatesCache.at };
    }

    const generation = service.pendingUpdatesGeneration;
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
    if (generation === service.pendingUpdatesGeneration) {
        service.pendingUpdatesCache = { at: Date.now(), updates };
    }
    return { updates, checkedAt: Date.now() };
}


/**
 * The discovery sweep: pull every installed managed app's image, then refresh the pending
 * answer. Per-app failures are logged and never take the sweep down — a registry being
 * unreachable is a fact to note, not a reason to stop asking about the others.
 */
export async function checkAllForUpdates(service: AppService): Promise<void> {
    for (const app of [...service.allApps]) {
        if (!app.values.managed || !app.values.installed || !app.values.image) {
            continue;
        }
        // Never move the tag under a running install or update: the candidate and the swap
        // re-resolve it at container-run time, and a sweep landing inside that window would
        // boot bytes nobody reviewed — or fail the update late with half of it applied.
        if (service.isRunning(app._hid.toString())) {
            continue;
        }
        try {
            await service.containerRuntime.pull(String(app.values.image));
        } catch (e) {
            consoleWarn(`Update check: pulling ${app.values.image} failed — ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    service.forgetPendingUpdates();
    await getPendingUpdates(service);

    // The reconcile's retry ride: whatever boot could not converge (registry down, daemon
    // still starting) gets another chance every sweep. In-sync apps cost three local
    // reads and no pull.
    await reconcileApps(service).catch(() => undefined);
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
