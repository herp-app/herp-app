import type AppService from '../AppService.js';
import type { SystemLogVariant } from '../../systemLogMessages/SystemLogMessageError.js';
import AppError from '../AppError.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import DataError from '../../systemLogMessages/DataError.js';
import MigrationService from '../../migrations/MigrationService.js';
import { hasAppCredentials } from '../container/appCredentials.js';
import { appAlias } from '../container/runContainer.js';
import type App from '../model/App.js';
import {
    SIDECAR_FAILED_STATUS, deployApp, ensureSidecarsPresent, sameSidecarBlock, sidecarBlockOfInstallation, sidecarBlockOfRecord,
} from '../sidecars/sidecars.js';
import { performInstall } from '../install/performInstall.js';
import { performUpdate } from '../update/performUpdate.js';
import { consoleError, consoleLog, consoleWarn } from '../../utils/helper.js';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import UserService from '../../user/UserService.js';
import { announceAppState } from '../live/appState.js';
import { ContainerState } from '../runtime/ContainerRuntime.js';
import { stableStringify } from 'herp-types/utils';
import Semver from 'semver';
import { appUserEmail } from '../model/appUser.js';
import { matchesInstallationChecksum } from '../package/consent.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Bringing this environment in line with what the records claim, at boot.
 *
 * A configuration deploy carries app records from one environment to another, and they arrive
 * saying "installed" — of somewhere else. What actually makes an app installed is local: its
 * credentials on this host, its container, its migrations against this database. The reconcile is
 * what notices that difference and converges it, which is why it runs itself rather than waiting
 * for an operator who has no way of knowing.
 *
 * Everything here is best-effort and loud: a failure lands in the admin log with the reason, and
 * the next boot tries again. An app another run holds is skipped with a line of information: that
 * run is the newer truth. An install or update it runs announces itself with `app:state`, and so
 * does a container it brings back. Sidecars come back from the record only, with the app or alone
 * when the app container still runs. A sidecar that is there but does not run comes back too, while
 * its app runs. A stopped app keeps its sidecars stopped. An optional sidecar that does not start
 * does not stop the app, it is only reported. One that had failed and runs again gets its own line,
 * so the reconcile does not add a second one. The record is a yml anybody can edit, and its
 * sidecars are not part of the checksum. So before a sidecar starts, the image must still hash to the recorded
 * consent, and the sidecars on the record must be the ones of that consent.
 */

/**
 * Reconcile speaks through the system log — an unattended boot has no operator at the console,
 * and a skip nobody can find is indistinguishable from a success. Console output rides along
 * for development; the log write itself must never be the reason a convergence fails.
 */
export function reconcileLog(variant: SystemLogVariant, message: string): void {
    (variant === 'error' ? consoleError : variant === 'warning' ? consoleWarn : consoleLog)(message);
    try {
        SystemLogMessageService.getInstance().log({ message, variant, source: 'server', details: 'app reconcile' });
    } catch {
        // Logging is bookkeeping.
    }
}


/** Seed markers for installed records that have none yet. Tolerant: no tracker, no seeding. */
export async function seedLocalVersions(service: AppService): Promise<void> {
    for (const record of service.allApps) {
        if (!record.values.installed) {
            continue;
        }
        const name = String(record.values.name ?? '');
        const version = String(record.values.installedVersion ?? record.values.version ?? '');
        if (!name || !version) {
            continue;
        }
        try {
            const tracker = MigrationService.getInstance().tracker;
            if (await tracker.getAppVersion(name) === undefined) {
                await tracker.setAppVersion(name, version);
            }
        } catch (e) {
            // Per app, not a bail-out: one transient read must not cost the others their
            // marker until the next restart.
            consoleWarn(`Seeding the completed-version marker of "${name}" failed: ${errorMessage(e)}`);
            continue;
        }
    }
}


/**
 * Converge every managed record to what its deployed yml prescribes — the application-builder
 * flow: consent in a test environment, deploy only the configuration tree, restart. A record
 * that claims installed into a fresh environment is installed; one whose environment completed
 * an older version than it prescribes is updated. Both run the ordinary machinery under the
 * consent that TRAVELLED with the record — the deploy is the review, and nothing the recorded
 * checksum does not cover is ever applied.
 *
 * Never throws: each app converges (or fails) on its own, and a failure is a log line plus
 * an untouched record — the operator's UI paths all still work.
 */
export async function reconcileApps(service: AppService): Promise<void> {
    if (getContainerRuntimeConfig().reconcileOnBoot === false || !service.containerRuntime.available) {
        return;
    }
    for (const record of [...service.allApps]) {
        const values = record.values;
        if (!values.managed || !values.installed || !String(values.image ?? '')) {
            continue;
        }
        const id = record._hid.toString();
        // A run of the app, or of another app that switches on features of it, holds it: that run
        // is the newer truth, and the next sweep looks again.
        if (service.isRunning(id)) {
            reconcileLog('info', `Reconcile of "${values.name}" skipped: another run holds the app. The next sweep tries again.`);
            continue;
        }
        try {
            await service.exclusively(id, () => reconcileApp(service, id));
        } catch (e) {
            reconcileLog('error', `Reconcile of "${values.name}" did not complete: ${errorMessage(e)}`);
        }
    }
}


/** One app's convergence. Runs under the lock of the app (`AppService.exclusively`); throws to the loop's log. */
export async function reconcileApp(service: AppService, id: string): Promise<void> {
    const app = service.requireAppById(id);
    const values = app.values;
    const name = String(values.name ?? '');
    const target = String(values.installedVersion ?? values.version ?? '');
    if (!target || !String(values.installationChecksum ?? '')) {
        reconcileLog('warning', `Reconcile of "${name}": the record carries no ${target ? 'consent' : 'version'} — nothing to converge under.`);
        return;
    }

    // What THIS environment has: the app user, the handed-over credentials, and the
    // completion marker. None of the three travels with a configuration deploy.
    const email = appUserEmail(name);
    const users = await UserService.getInstance().countUsersWithEmail(email);
    if (users > 1) {
        reconcileLog('error', `Reconcile of "${name}": ${users} users carry ${email} — leftovers an operator has to clean up first.`);
        return;
    }
    const credentials = await hasAppCredentials(appAlias(app));
    const local = await MigrationService.getInstance().tracker.getAppVersion(name).catch(() => undefined);

    const behind = local !== undefined && Boolean(Semver.valid(local)) && Boolean(Semver.valid(target))
        && Semver.lt(local, target);
    // The user is the authoritative fresh-environment marker. Missing credentials alone route
    // to a reinstall ONLY when the environment is not behind: a behind one runs its update
    // first — its data migrations must not be skipped over a broken file — and the NEXT sweep,
    // level then, repairs the credentials through the install path's reuse branch.
    const freshEnvironment = users === 0 || (!credentials && !behind);

    if (!freshEnvironment && !behind) {
        await ensureContainerPresent(service, id);
        return;
    }

    // The image is what everything is read from and verified against — pulled first, so a
    // registry that is down becomes one warning instead of a half-run.
    await service.containerRuntime.pull(String(values.image));

    if (freshEnvironment) {
        const reason = users === 0 ? 'no app user' : 'no handed-over credentials';
        reconcileLog('info', `Reconciling "${name}": the record claims installed, this environment has ${reason} — installing under the recorded consent.`);
        await performInstall(service, id, true);
        reconcileLog('success', `Reconciled "${name}": installed at ${target}.`);
    } else {
        if (!credentials) {
            reconcileLog('warning', `Reconciling "${name}": its credentials file is missing or unreadable — updating first, the next sweep reissues the credentials.`);
        }
        reconcileLog('info', `Reconciling "${name}": this environment completed ${local}, the record prescribes ${target} — updating under the recorded consent.`);
        await performUpdate(service, id, { fromVersion: local });
        reconcileLog('success', `Reconciled "${name}": updated ${local} → ${target}.`);
    }
}


/**
 * An in-sync record whose container is gone (pruned host, crashed daemon): bring it back —
 * but only when the image on this host still IS the installed version AND still hashes to the
 * recorded consent. The hourly sweep moves tags without an operator watching, so unlike the
 * operator-invoked redeploy this start trusts nothing it has not verified. Anything else is an
 * update and belongs to the operator's review.
 */
async function ensureContainerPresent(service: AppService, id: string): Promise<void> {
    const app = service.requireAppById(id);
    const containerId = String(app.values.containerId ?? '');
    const running = containerId ? await service.containerRuntime.inspect(containerId).catch(() => undefined) : undefined;
    if (running) {
        // The container is there. While it runs, a sidecar that is gone comes back from the record,
        // but only after the record is checked against the consent. The image is read only when a
        // sidecar is missing. An app the operator stopped keeps its sidecars stopped.
        if (running.state !== ContainerState.Running) {
            return;
        }
        const recorded = [...app.values.sidecarContainers ?? []];
        const sidecarContainers = await ensureSidecarsPresent(service, app, () => sidecarsAgreedTo(service, app));
        if (sidecarContainers && stableStringify(sidecarContainers) !== stableStringify(recorded)) {
            await service.writeApp(service.requireAppById(id), { sidecarContainers });
            announceAppState(app._hid.toString());
            // A sidecar that had failed got its own line when it runs again. This line is for the
            // ones that were gone without a failure, so one recovery gives one line.
            const failedBefore = new Set(recorded.filter((entry) => entry.containerStatus === SIDECAR_FAILED_STATUS).map((entry) => entry.name));
            const backWithoutOwnLine = sidecarContainers.some((entry) => !failedBefore.has(entry.name)
                && stableStringify(entry) !== stableStringify(recorded.find((before) => before.name === entry.name)));
            if (backWithoutOwnLine && sidecarContainers.every((entry) => entry.containerStatus !== SIDECAR_FAILED_STATUS)) {
                reconcileLog('success', `Reconciled "${app.name}": its missing sidecars run again.`);
            }
        }
        return;
    }

    const target = String(app.values.installedVersion ?? app.values.version ?? '');
    const packaged = await service.packagedVersion(String(app.values.image)).catch(() => undefined);
    if (!packaged || packaged !== target) {
        reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host reads ${packaged ?? 'unreadable'} while ${target} is installed — not starting it. Redeploy or update through the UI.`);
        return;
    }
    const read = await service.readInstallation(app).catch(() => undefined);
    if (!read || !matchesInstallationChecksum(read.data, target, String(app.values.installationChecksum ?? ''))) {
        reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host no longer hashes to the recorded consent — not starting it. Review the update through the UI.`);
        return;
    }
    const agreedBlock = sidecarBlockOfInstallation(read.data);
    if (!sameSidecarBlock(agreedBlock, sidecarBlockOfRecord(app))) {
        reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the sidecars on its record are not the ones that were agreed to — not starting it. Fix the record or review the update through the UI.`);
        return;
    }

    reconcileLog('info', `Reconciling "${app.name}": the container is gone — starting it from the installed image.`);
    const deployment = await deployApp(service, app, {
        block: agreedBlock,
        choices: app.values.sidecarsEnabled,
        log: (message) => reconcileLog('info', `Reconcile of "${app.name}": ${message}`),
    });
    await service.writeApp(service.requireAppById(id), {
        containerId: deployment.containerId,
        containerStatus: 'running',
        sidecarContainers: deployment.sidecarContainers ?? null,
    });
    announceAppState(app._hid.toString());
    reconcileLog('success', `Reconciled "${app.name}": its container is back at ${target}.`);
}


/**
 * Whether the sidecars on the record are still what the operator agreed to: the image must hash to
 * the recorded consent, and the sidecar block of that consent must be the one on the record. Says
 * why in the log when not.
 */
async function sidecarsAgreedTo(service: AppService, app: App): Promise<boolean> {
    const target = String(app.values.installedVersion ?? app.values.version ?? '');
    const read = await service.readInstallation(app).catch(() => undefined);
    if (!read || !matchesInstallationChecksum(read.data, target, String(app.values.installationChecksum ?? ''))) {
        reconcileLog('warning', `Reconcile of "${app.name}": a sidecar is gone, but the image on this host no longer hashes to the recorded consent — not starting it. Review the update through the UI.`);
        return false;
    }
    if (!sameSidecarBlock(sidecarBlockOfInstallation(read.data), sidecarBlockOfRecord(app))) {
        reconcileLog('warning', `Reconcile of "${app.name}": a sidecar is gone, but the sidecars on its record are not the ones that were agreed to — not starting it. Fix the record or review the update through the UI.`);
        return false;
    }
    return true;
}
