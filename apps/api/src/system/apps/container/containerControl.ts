import type { IAppLogLine, IAppManifestSidecar, IAppSidecarContainer } from 'herp-types';
import type App from '../model/App.js';
import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import { announceAppState } from '../live/appState.js';
import { logTimeToSeconds } from '../runtime/demuxLogs.js';
import { ContainerState } from '../runtime/ContainerRuntime.js';
import { SIDECAR_FAILED_STATUS, isOptionalSidecar, reportOptionalSidecar, reportSidecarRunsAgain, waitForRegistration } from '../sidecars/sidecars.js';

/**
 * @file Steering the container of an app the core runs: start, stop, restart, what state it is
 * in right now, and its log.
 *
 * The lightest of the container operations — nothing is created or destroyed here, so unlike an
 * install or a redeploy these are safe to hand to an operator as buttons. Each one refuses an app
 * whose container the core does not run, because there would be nothing to steer. A start, stop or
 * restart that ran is announced with `app:state`.
 *
 * The sidecars of the app go with it, so a stopped app leaves no sidecar running (and no port a
 * sidecar published). The order is the one of a deploy: the sidecars that start before the app, the
 * app, then the startAfterApp sidecars once the app registered. A stop goes the other way round. The
 * record keeps the state of the app and of each sidecar.
 *
 * An optional sidecar that does not start or restart does not stop the app. Its entry gets the
 * status `failed` and keeps its container, so the app page shows it, the next start tries it again,
 * and the reconcile brings it back while the app runs. It keeps this status as long as it does not
 * run, also after a stop. The system log hears about it only when its status changes: a warning when
 * it fails the first time, and an info line once the record says that it runs again. A sidecar that
 * failed before stays quiet when it fails again. A stop has no log of its own, so a sidecar that does
 * not stop always gets a warning: it may still hold its ports.
 *
 * A required one that does not start keeps the app from starting, and a stop still stops all it can
 * before it fails. When a start or restart fails and the app does not run after it, the sidecars this
 * call started are stopped again, so they hold no port for an app that is down. A sidecar that has
 * no container (it did not start at the deploy) is left out here. A redeploy or the reconcile starts
 * it again.
 */

/** What an operator can do with the container of an app. */
type LifecycleOp = 'start' | 'stop' | 'restart';

/** The past tense for the system log. */
const DID_NOT: Record<LifecycleOp, string> = { start: 'did not start', stop: 'did not stop', restart: 'did not restart' };

/**
 * What the system log adds after the reason. After a failed stop the app is down, but the sidecar
 * may still run and hold a port it published.
 */
const AFTER_FAILURE: Record<LifecycleOp, string | undefined> = {
    start: undefined,
    stop: 'It may still run, with the ports it published. Stop it on the docker host when it does.',
    restart: undefined,
};

/** A sidecar container on the record, with its sidecar from the consented block when there is one. */
interface IRecordedSidecar {
    entry: IAppSidecarContainer;
    sidecar?: IAppManifestSidecar;
}

/** Which part of the log of an app {@link getAppLogs} reads. */
export interface IAppLogsQuery {
    /** Only the last this many lines. */
    tail: number;
    /** Only the lines from this time on (the time of the last line the client has), that line included. */
    since?: string;
}

/** Resolve an app that the core actually manages a container for, or throw. */
function requireManagedContainer(service: AppService, id: string): { app: App; containerId: string } {
    const app = service.requireAppById(id);
    if (!app.managed) {
        throw new AppError('badData', `App ${app.name} is not core-managed; its container cannot be controlled.`);
    }
    // A managed app gets its container with the install, and loses it when an update or redeploy fails.
    if (!app.containerId) {
        throw new AppError('badData', `App ${app.name} has no container yet. Install it first.`);
    }
    return { app, containerId: app.containerId };
}

/** The sidecar containers on the record that have a container, split by when they start. */
function recordedSidecars(app: App): { before: Array<IRecordedSidecar>; after: Array<IRecordedSidecar> } {
    const recorded = (app.values.sidecarContainers ?? [])
        .filter((entry) => entry.containerId)
        .map((entry) => ({ entry, sidecar: (app.values.sidecars ?? []).find((sidecar) => sidecar.name === entry.name) }));
    return {
        before: recorded.filter((item) => !item.sidecar?.startAfterApp),
        after: recorded.filter((item) => item.sidecar?.startAfterApp),
    };
}

/** What one run of an op did on the sidecars of an app. */
interface ISteered {
    /** The sidecars the op ran on without a failure, in order. */
    done: Array<IRecordedSidecar>;
    /** The names of the optional sidecars that failed. */
    failedOptional: Set<string>;
}

/**
 * Run the op on these sidecars. An optional one that fails is reported and noted in `steered`. For
 * a required one the first failure is returned: a start stops there, a stop goes on with the rest.
 * The system log hears only a change of the status on the record (see the top of this file).
 */
async function steerSidecars(
    service: AppService,
    app: App,
    sidecars: ReadonlyArray<IRecordedSidecar>,
    op: LifecycleOp,
    keepGoing: boolean,
    steered: ISteered,
): Promise<unknown> {
    let failure: unknown;
    for (const item of sidecars) {
        const { entry, sidecar } = item;
        // A stop has no log of its own, and a sidecar that does not stop may still hold its port.
        // So a failed stop always warns.
        const failedBefore = op !== 'stop' && entry.containerStatus === SIDECAR_FAILED_STATUS;
        try {
            await service.containerRuntime[op](entry.containerId);
            steered.done.push(item);
        } catch (error) {
            if (sidecar && isOptionalSidecar(sidecar)) {
                reportOptionalSidecar(app, sidecar, DID_NOT[op], error, { after: AFTER_FAILURE[op], failedBefore });
                steered.failedOptional.add(entry.name);
                continue;
            }
            failure ??= error;
            if (!keepGoing) {
                break;
            }
        }
    }
    return failure;
}

/**
 * The sidecar entries of the record with the state each container is in now. One that is gone is
 * `removed`. One in `failed` (an optional sidecar that did not start or restart) gets the status
 * `failed` and keeps its container. One that was `failed` before the op and does not run after it
 * stays `failed`, for example after a stop. So the next start that fails again is no news.
 */
async function sidecarStates(
    service: AppService,
    app: App,
    failed: ReadonlySet<string>,
    failedBefore: ReadonlySet<string>,
): Promise<Array<IAppSidecarContainer> | undefined> {
    const recorded = app.values.sidecarContainers;
    if (!recorded?.length) {
        return undefined;
    }
    const states: Array<IAppSidecarContainer> = [];
    for (const entry of recorded) {
        if (!entry.containerId) {
            states.push(entry);
            continue;
        }
        if (failed.has(entry.name)) {
            states.push({ ...entry, containerStatus: SIDECAR_FAILED_STATUS });
            continue;
        }
        const info = await service.containerRuntime.inspect(entry.containerId).catch(() => undefined);
        const stillFailed = info !== undefined && info.state !== ContainerState.Running && failedBefore.has(entry.name);
        states.push({ ...entry, containerStatus: stillFailed ? SIDECAR_FAILED_STATUS : info?.state ?? 'removed' });
    }
    return states;
}

/** The names of the sidecars whose entry on the record says `failed`. */
function failedSidecarNames(app: App): Set<string> {
    return new Set((app.values.sidecarContainers ?? [])
        .filter((entry) => entry.containerStatus === SIDECAR_FAILED_STATUS)
        .map((entry) => entry.name));
}

/** Whether the container of the app runs now. One docker cannot tell about counts as not running. */
async function appRuns(service: AppService, containerId: string): Promise<boolean> {
    const info = await service.containerRuntime.inspect(containerId).catch(() => undefined);
    return info?.state === ContainerState.Running;
}

/** Run the op on the app and its sidecars, in order, and throw the first failure that counts. */
async function steerAppAndSidecars(service: AppService, app: App, containerId: string, op: LifecycleOp, steered: ISteered): Promise<void> {
    const runtime = service.containerRuntime;
    const { before, after } = recordedSidecars(app);
    if (op === 'stop') {
        const afterFailure = await steerSidecars(service, app, after, op, true, steered);
        let appFailure: unknown;
        await runtime.stop(containerId).catch((error: unknown) => { appFailure = error; });
        const beforeFailure = await steerSidecars(service, app, before, op, true, steered);
        const failure = appFailure ?? afterFailure ?? beforeFailure;
        if (failure !== undefined) {
            throw failure;
        }
        return;
    }

    try {
        const beforeFailure = await steerSidecars(service, app, before, op, false, steered);
        if (beforeFailure !== undefined) {
            // A required sidecar is not there, so the app is not started without it.
            throw beforeFailure;
        }
        const since = Date.now();
        await runtime[op](containerId);
        if (after.length) {
            // Like a deploy: the startAfterApp sidecars read what the app writes at its boot. When the
            // app does not register in time, they start anyway with what it wrote the last time.
            await waitForRegistration(service, app._hid.toString(), since);
            const afterFailure = await steerSidecars(service, app, after, op, false, steered);
            if (afterFailure !== undefined) {
                throw afterFailure;
            }
        }
    } catch (error) {
        // A restart whose sidecar failed before the app was touched leaves a running app, and the
        // sidecars stay with it. An app that is down gets no running sidecar.
        if (!await appRuns(service, containerId)) {
            for (const { entry } of steered.done) {
                await runtime.stop(entry.containerId).catch(() => undefined);
            }
        }
        throw error;
    }
}

/**
 * Run a lifecycle op on the app and its sidecars, then write the freshly inspected states onto
 * the app record. The states are written also when the op failed, so the record says what really runs.
 */
async function controlContainer(service: AppService, id: string, op: LifecycleOp): Promise<App> {
    const { app, containerId } = requireManagedContainer(service, id);
    const failedBefore = failedSidecarNames(app);
    const steered: ISteered = { done: [], failedOptional: new Set() };
    let failure: unknown;
    try {
        await steerAppAndSidecars(service, app, containerId, op, steered);
    } catch (error) {
        failure = error;
    }

    // What actually happened, not what was asked for: the state comes from the daemon. Read again,
    // because a registration while a startAfterApp sidecar waited replaced the record. A sidecar
    // that did not stop keeps the state docker reports, so the record says when it still runs.
    const current = service.requireAppById(id);
    const info = failure === undefined
        ? await service.containerRuntime.inspect(containerId)
        : await service.containerRuntime.inspect(containerId).catch(() => undefined);
    const sidecarContainers = await sidecarStates(service, current, op === 'stop' ? new Set() : steered.failedOptional, failedBefore);
    const written = await service.writeApp(current, {
        ...(info ? { containerStatus: info.state } : {}),
        ...(sidecarContainers ? { sidecarContainers } : {}),
    });
    announceAppState(written._hid.toString());
    if (op !== 'stop') {
        reportRecovered(written, failedBefore, sidecarContainers);
    }
    if (failure !== undefined) {
        throw failure;
    }
    return written;
}

/**
 * Tell about each sidecar that was `failed` before the op and runs after it. Only what the record
 * says now counts: a sidecar that was stopped again, because the app did not start, does not run.
 */
function reportRecovered(app: App, failedBefore: ReadonlySet<string>, states: ReadonlyArray<IAppSidecarContainer> | undefined): void {
    for (const entry of states ?? []) {
        const sidecar = (app.values.sidecars ?? []).find((item) => item.name === entry.name);
        if (sidecar && failedBefore.has(entry.name) && entry.containerStatus === ContainerState.Running) {
            reportSidecarRunsAgain(app, sidecar);
        }
    }
}


/** Start a managed app's container and its sidecars. */
export function startApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, 'start');
}

/** Stop a managed app's container and its sidecars. */
export function stopApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, 'stop');
}

/** Restart a managed app's container and its sidecars (replaces the SDK process-exit self-restart). */
export function restartApp(service: AppService, id: string): Promise<App> {
    return controlContainer(service, id, 'restart');
}

/**
 * Live docker state of a managed app's container, for the manage page to poll — so a crashed
 * container is reflected instead of the last persisted status. Non-managed / unknown ⇒ 'unknown'.
 */
export async function getContainerState(service: AppService, id: string): Promise<{ state: string }> {
    const app = service.requireAppById(id);
    if (!app.managed || !app.containerId) {
        return { state: 'unknown' };
    }
    try {
        const info = await service.containerRuntime.inspect(app.containerId);
        return { state: info.state };
    } catch {
        return { state: 'unknown' };
    }
}

/**
 * The log of the container of an app the core runs, oldest line first. The `since` time of the
 * client turns into the seconds docker takes. Docker includes the line of that time, so the client
 * drops the lines it already has. An app the core does not run has no container to read.
 */
export async function getAppLogs(service: AppService, id: string, query: IAppLogsQuery): Promise<Array<IAppLogLine>> {
    const { containerId } = requireManagedContainer(service, id);
    let since: number | undefined;
    if (query.since !== undefined) {
        since = logTimeToSeconds(query.since);
        if (since === undefined) {
            throw new AppError('badData', `"${query.since}" is no time. Send the time of a log line, like 2026-11-15T10:00:00.123456789Z.`);
        }
    }
    return service.containerRuntime.logs(containerId, since === undefined ? { tail: query.tail } : { tail: query.tail, since });
}
