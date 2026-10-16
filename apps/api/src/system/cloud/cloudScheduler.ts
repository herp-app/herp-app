/**
 * @file The timers of Cloud Connect, behind a seam: the hourly entitlement refresh, the spacing of
 * pushed refreshes and, with the tunnel, its reconnects and heartbeats. Specs pass a scheduler they
 * advance by hand instead of jest's fake timers, which would also freeze the real sockets, the
 * in-process fakes and mongoose that run in the same process.
 */

/** A scheduled task, until it ran or was cancelled. */
export interface ICloudTimer {
    cancel(): void;
}

export interface ICloudScheduler {
    /** Runs `task` once after `delayMs`. The timer never keeps the process alive on its own. */
    schedule(task: () => void, delayMs: number): ICloudTimer;
}

/** The real timers, unref'd: Cloud Connect never holds up a shutdown. */
export const systemCloudScheduler: ICloudScheduler = {
    schedule(task, delayMs) {
        const handle = setTimeout(task, Math.max(0, delayMs));
        handle.unref();
        return { cancel: () => clearTimeout(handle) };
    },
};
