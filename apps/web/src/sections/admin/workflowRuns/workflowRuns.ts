import type { IWorkflowJobSummaryWire, WorkflowJobStatus, WorkflowJobStatusCounts } from "herp-types";

/**
 * @file Pure helpers of the workflow run list: the request paths (status filter, paging), the total
 * over the status counts and the concurrency text of a run (unit-tested in workflowRuns.spec).
 */

/** The page sizes the run list offers. */
export const RUNS_PAGE_SIZES: ReadonlyArray<number> = [25, 50, 100];

/** How often the counts and the table reload while the page is open. */
export const RUNS_REFRESH_MS = 10_000;

/** One page of the runs of all workflows, newest first, optionally of one status. */
export function runsListPath(query: { status?: WorkflowJobStatus; page: number; rowsPerPage: number }): string {
    const params = new URLSearchParams();
    if (query.status) params.set("status", query.status);
    params.set("limit", String(query.rowsPerPage));
    params.set("skip", String(query.page * query.rowsPerPage));
    return `/workflows/jobs?${params.toString()}`;
}

/** The number of runs per status over all workflows. */
export function runsCountsPath(): string {
    return "/workflows/jobs/counts";
}

/** All runs the store still keeps (finished ones are purged after their retention). */
export function totalOfCounts(counts: WorkflowJobStatusCounts | undefined): number {
    if (!counts) return 0;
    return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

/** The concurrency policy of a run and the key it was grouped by, e.g. "queue · order-42". */
export function concurrencyLabel(job: Pick<IWorkflowJobSummaryWire, "concurrencyPolicy" | "concurrencyKey">): string | undefined {
    const parts = [job.concurrencyPolicy, job.concurrencyKey].filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(" · ") : undefined;
}
