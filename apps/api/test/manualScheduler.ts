import type { ICloudScheduler, ICloudTimer } from "../src/system/cloud/cloudScheduler.js";

interface IScheduledTask {
    due: number;
    order: number;
    task: () => void;
}

/**
 * A clock and a Cloud Connect scheduler that move only when a spec says so, in place of jest's fake
 * timers: those would also freeze the real sockets, the in-process fakes and mongoose that share
 * the process. `now` is the local clock to hand to the services; `advance` moves it and runs every
 * task that falls due on the way, in order. What a task starts asynchronously (a fetch, a write)
 * runs on its own; the spec awaits it, for example with the service's `settled()`.
 */
export class ManualScheduler implements ICloudScheduler {
    private _now: number;
    private _order = 0;
    private _tasks: Array<IScheduledTask> = [];

    constructor(start: number = Date.parse("2026-10-15T12:00:00.000Z")) {
        this._now = start;
    }

    /** The clock in milliseconds; pass it on as `now`. */
    public readonly now = (): number => this._now;

    public schedule(task: () => void, delayMs: number): ICloudTimer {
        const scheduled: IScheduledTask = { due: this._now + Math.max(0, delayMs), order: this._order++, task };
        this._tasks.push(scheduled);
        return { cancel: () => { this._tasks = this._tasks.filter((entry) => entry !== scheduled); } };
    }

    /** The pending tasks' delays from now, soonest first. */
    public pendingDelays(): Array<number> {
        return this._sorted().map((entry) => entry.due - this._now);
    }

    /** Moves the clock by `ms`, running each task as its time comes. */
    public advance(ms: number): void {
        const target = this._now + ms;
        for (;;) {
            const next = this._sorted().find((entry) => entry.due <= target);
            if (!next) {
                break;
            }
            this._tasks = this._tasks.filter((entry) => entry !== next);
            this._now = Math.max(this._now, next.due);
            next.task();
        }
        this._now = target;
    }

    private _sorted(): Array<IScheduledTask> {
        return [...this._tasks].sort((a, b) => a.due - b.due || a.order - b.order);
    }
}
