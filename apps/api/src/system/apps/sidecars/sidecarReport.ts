import type { IAppManifestSidecar, IAppSidecarContainer } from 'herp-types';
import type App from '../model/App.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file What herp tells about an optional sidecar that did not start, and when.
 *
 * A required sidecar that does not start fails the deploy. An optional one (`required: false`) does
 * not: the app runs without it, and the record keeps an entry for it
 * without a container id and with the status `failed`, so the app page can show it. This entry is
 * kept also when the deploy fails later. The env of the app names every enabled sidecar, also one
 * that did not start, so the app reaches it as soon as the reconcile brought it back, without a
 * redeploy. Until then the app gets a connection error, like with the short name. The reconcile
 * tries it again while the app runs, and so it does with a sidecar whose container is there but
 * does not run.
 *
 * The system log hears about an optional sidecar only when its status on the record changes. The
 * first failure, or a failure after it ran, writes a warning. A sidecar that failed before and now
 * runs again writes an info line, but only once the deploy succeeded: a deploy that fails later
 * removes the sidecars it started. When it fails again with the status `failed` on the record, for
 * example because its port stays taken, the hourly sweep, a redeploy and a start stay quiet. The
 * app page still shows it as failed. The log of the run (the install or update document) still gets
 * the line. The candidate of an update has no status on the record, so its `-next` sidecars always
 * warn.
 */

/**
 * The status on the record of an optional sidecar that did not start. After a deploy it has no
 * container id. After a start or restart it keeps its container, so the next start tries it again.
 */
export const SIDECAR_FAILED_STATUS = 'failed';

/** How {@link reportOptionalSidecar} tells about a failure. */
export interface IOptionalSidecarReport {
    /** The log of the run, when there is one. It always gets the line. */
    log?: (message: string) => void;
    /** What ends the line. By default that the app runs without it. */
    after?: string;
    /**
     * The record says already that this sidecar failed. Then the status does not change, and the
     * system log does not get the same warning again.
     */
    failedBefore?: boolean;
}

/** Write a line about a sidecar to the system log (never a notification). It never fails the caller. */
function sidecarSystemLog(message: string, variant: 'warning' | 'info'): void {
    try {
        SystemLogMessageService.getInstance().log({ message, variant, source: 'server', details: 'app sidecar' });
    } catch {
        // The log is bookkeeping.
    }
}

/** Whether the record of the app says that this sidecar failed (status `failed`). */
export function sidecarFailedOnRecord(app: App, name: string): boolean {
    return (app.values.sidecarContainers ?? []).some((entry) => entry.name === name && entry.containerStatus === SIDECAR_FAILED_STATUS);
}

/**
 * Tell that an optional sidecar did not start, stop or restart: a warning in the system log and a
 * line in the log of the run, when there is one. When the record says already that it failed, only
 * the log of the run gets it (see the top of this file).
 */
export function reportOptionalSidecar(
    app: App,
    sidecar: IAppManifestSidecar,
    what: string,
    error: unknown,
    report: IOptionalSidecarReport = {},
): void {
    const reason = errorMessage(error);
    const message = `The optional sidecar ${sidecar.label} of the app ${app.name} ${what}: ${reason}. ${report.after ?? 'The app runs without it.'}`;
    report.log?.(message);
    if (!report.failedBefore) {
        sidecarSystemLog(message, 'warning');
    }
}

/** Tell that an optional sidecar that had failed runs again: an info line in the system log and in the log of the run. */
export function reportSidecarRunsAgain(app: App, sidecar: IAppManifestSidecar, log?: (message: string) => void): void {
    const message = `The optional sidecar ${sidecar.label} of the app ${app.name} runs again.`;
    log?.(message);
    sidecarSystemLog(message, 'info');
}

/** The record entry of an optional sidecar that did not start. */
export function failedSidecar(sidecar: IAppManifestSidecar): IAppSidecarContainer {
    return { name: sidecar.name, containerId: '', containerStatus: SIDECAR_FAILED_STATUS };
}

/**
 * Tell about each sidecar whose entry on the record of `app` says `failed` and that runs now. Called
 * only when the deploy succeeded, because a deploy that fails later removes the sidecars it started.
 */
export function reportRecoveredSidecars(
    app: App,
    sidecars: ReadonlyArray<IAppManifestSidecar>,
    entries: ReadonlyArray<IAppSidecarContainer>,
    log?: (message: string) => void,
): void {
    for (const sidecar of sidecars) {
        const entry = entries.find((item) => item.name === sidecar.name);
        if (entry?.containerId && entry.containerStatus !== SIDECAR_FAILED_STATUS && sidecarFailedOnRecord(app, sidecar.name)) {
            reportSidecarRunsAgain(app, sidecar, log);
        }
    }
}
