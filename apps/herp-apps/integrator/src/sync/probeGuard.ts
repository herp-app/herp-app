import type { ISyncTableStatus } from "../adapterTable/AdapterTable.js";

/** `data.error` of a refused probe start; the workshop service matches on "table busy". */
export const PROBE_BUSY_ERROR = "table busy — probe refused";

/**
 * One run per table at a time: a probe may not start while the table is
 * busy with a run this task did not start (the real sync, a refresh, a
 * dry run or another probe). Returns the status to answer with — the
 * running status plus the refusal in `error` — or undefined when the probe
 * may start. An own run in flight is handled by the task's in-flight guard
 * (it answers the running status without starting another run), so it is
 * never a refusal here.
 */
export function refuseProbeWhenBusy(
    status: ISyncTableStatus | undefined,
    ownRunInFlight: boolean,
): ISyncTableStatus | undefined {
    if (ownRunInFlight || status?.status !== "busy") return undefined;
    return { ...status, error: PROBE_BUSY_ERROR };
}
