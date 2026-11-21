import { AsyncLocalStorage } from "node:async_hooks";

/**
 * @file The tenant an app acts in for one piece of work — a workflow node's
 * execution, in which the core names the job's tenant. Every herp call made
 * inside that work (reads and writes alike) goes to that tenant without being
 * told, so a record the app creates for a job lands in the job's tenant and an
 * app cannot forget to say which one.
 *
 * An explicit tenant on a call still wins, and `tenant: null` reads the
 * installation's default tenant on purpose (a template shared from it).
 */

const scope = new AsyncLocalStorage<{ tenant?: string }>();

/** Runs `work` with `tenant` as the tenant of every herp call made inside it. */
export function runInTenant<T>(tenant: string | undefined, work: () => T): T {
    return scope.run({ tenant }, work);
}

/** The tenant of the work in progress, or nothing outside one. */
export function currentTenant(): string | undefined {
    return scope.getStore()?.tenant;
}
