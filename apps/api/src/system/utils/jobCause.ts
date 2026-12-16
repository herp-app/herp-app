import { AsyncLocalStorage } from "node:async_hooks";

/**
 * @file The cause of what a running workflow job does: the runner runs each job inside its cause
 * (the job and whether it runs in the background), so a write the job makes and a signal it sends
 * know the job without a handle passed through every node. The content bus puts the cause on the
 * change event, and the workflows a background job starts, directly or through its writes, run in
 * the background too. Code outside of a job's run finds no cause.
 */

/** The job a write or a start comes from, and whether that job runs in the background. */
export interface IJobCause {
    job: string;
    background: boolean;
}

const storage = new AsyncLocalStorage<IJobCause>();

/** Runs `task` as the job `cause`: everything it does, across async hops, knows the job. */
export function runWithJobCause<T>(cause: IJobCause, task: () => Promise<T>): Promise<T> {
    return storage.run(cause, task);
}

/** The job the current code runs for, if it runs inside one. */
export function currentJobCause(): IJobCause | undefined {
    return storage.getStore();
}
