import type AppService from '../AppService.js';
import type { SystemLogVariant } from '../../systemLogMessages/SystemLogMessageError.js';
import AppError from '../AppError.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import DataError from '../../systemLogMessages/DataError.js';
import MigrationService from '../../migrations/MigrationService.js';
import { hasAppCredentials } from '../package/appCredentials.js';
import { appAlias, runContainer } from '../container/runContainer.js';
import { performInstall } from '../install/performInstall.js';
import { performUpdate } from '../update/performUpdate.js';
import { consoleError, consoleLog, consoleWarn } from '../../utils/helper.js';
import { getContainerRuntimeConfig } from '../../../serverconfig/index.js';
import UserService from '../../user/UserService.js';
import Semver from 'semver';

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
 * the next boot tries again.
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
            consoleWarn(`Seeding the completed-version marker of "${name}" failed: ${e instanceof Error ? e.message : String(e)}`);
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
        try {
            await service.exclusively(record._hid.toString(), () => reconcileApp(service, record._hid.toString()));
        } catch (e) {
            // Also lands here when another run holds the app — that run IS the newer truth.
            reconcileLog('error', `Reconcile of "${values.name}" did not complete: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
}


/** One app's convergence. Runs inside {@link _exclusively}; throws to the loop's log. */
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
    const email = `${name}@herp.app`;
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
    if (containerId && await service.containerRuntime.inspect(containerId).catch(() => undefined)) {
        return;
    }

    const target = String(app.values.installedVersion ?? app.values.version ?? '');
    const packaged = await service.packagedVersion(String(app.values.image)).catch(() => undefined);
    if (!packaged || packaged !== target) {
        reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host reads ${packaged ?? 'unreadable'} while ${target} is installed — not starting it. Redeploy or update through the UI.`);
        return;
    }
    const read = await service.readInstallation(app).catch(() => undefined);
    if (!read || !service.matchesInstallationChecksum(read.data, target, String(app.values.installationChecksum ?? ''))) {
        reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host no longer hashes to the recorded consent — not starting it. Review the update through the UI.`);
        return;
    }

    reconcileLog('info', `Reconciling "${app.name}": the container is gone — starting it from the installed image.`);
    const startedId = await runContainer(service, app);
    await service.writeApp(service.requireAppById(id), { containerId: startedId, containerStatus: 'running' });
    reconcileLog('success', `Reconciled "${app.name}": its container is back at ${target}.`);
}
