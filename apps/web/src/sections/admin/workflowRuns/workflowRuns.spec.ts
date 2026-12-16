import { describe, it, expect } from "vitest";
import { concurrencyLabel, runsListPath, runsCountsPath, totalOfCounts } from "./workflowRuns";

/**
 * @file Specs of the run list's pure helpers: the request paths with status filter and paging,
 * the total over all status counts and the concurrency text of a run.
 */

describe("the run list requests", () => {
    it("ask for one page of all runs, newest first", () => {
        expect(runsListPath({ page: 0, rowsPerPage: 25 })).toBe("/workflows/jobs?limit=25&skip=0");
        expect(runsListPath({ page: 2, rowsPerPage: 50 })).toBe("/workflows/jobs?limit=50&skip=100");
    });

    it("filter by status when one is picked", () => {
        expect(runsListPath({ status: "failed", page: 1, rowsPerPage: 25 })).toBe("/workflows/jobs?status=failed&limit=25&skip=25");
    });

    it("count the runs of all workflows per status", () => {
        expect(runsCountsPath()).toBe("/workflows/jobs/counts");
    });
});

describe("the status counts", () => {
    it("add up to all runs kept", () => {
        expect(totalOfCounts({ pending: 1, running: 2, suspended: 3, compensating: 0, done: 10, failed: 4, cancelled: 0, compensated: 1 })).toBe(21);
        expect(totalOfCounts(undefined)).toBe(0);
    });
});

describe("the concurrency of a run", () => {
    it("names the policy and the key the run was grouped by", () => {
        expect(concurrencyLabel({ concurrencyPolicy: "queue", concurrencyKey: "order-42" })).toBe("queue · order-42");
        expect(concurrencyLabel({ concurrencyPolicy: "coalesce" })).toBe("coalesce");
        expect(concurrencyLabel({ concurrencyKey: "order-42" })).toBe("order-42");
        expect(concurrencyLabel({})).toBeUndefined();
    });
});
