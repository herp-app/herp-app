import { describe, it, expect } from "vitest";
import type { IWorkflowNodeRun } from "../workflowTypes";
import {
    buildNodeTraceMap,
    failedUndos,
    formatDurationMs,
    hasUnresolvedLeftovers,
    jobLeftovers,
    lastRunCanvasNodeId,
    runDurationMs,
} from "./workflowTrace";

/**
 * @file Specs of the pure trace helpers: per-canvas-node aggregation (loop children, iterations),
 * the execution frontier, durations and the leftovers of a job whose undo failed or that was
 * cancelled or crashed after creating records.
 */

function run(nodeId: string, overrides: Partial<IWorkflowNodeRun> = {}): IWorkflowNodeRun {
    return {
        nodeId,
        nodeType: "workflow/utility/debug",
        attempt: 1,
        status: "done",
        branch: "default",
        startedAt: "2026-07-01T10:00:00.000Z",
        endedAt: "2026-07-01T10:00:01.500Z",
        logs: [],
        ...overrides,
    };
}

/** Loop child run: real node id + structured containerId/iteration. */
function childRun(nodeId: string, containerId: string, iteration: number, overrides: Partial<IWorkflowNodeRun> = {}): IWorkflowNodeRun {
    return run(nodeId, { containerId, iteration, ...overrides });
}

describe("buildNodeTraceMap", () => {
    it("keys plain runs by node id with latest status + duration", () => {
        const map = buildNodeTraceMap([
            run("n1", { status: "suspended", endedAt: undefined }),
            run("n1", { attempt: 2, status: "done" }),
            run("n2", { status: "failed", error: "boom" }),
        ]);

        expect(map.get("n1")?.runs).toHaveLength(2);
        expect(map.get("n1")?.status).toBe("done");
        expect(map.get("n1")?.durationMs).toBe(1500);
        expect(map.get("n2")?.status).toBe("failed");
        expect(map.get("n3")).toBeUndefined();
    });

    it("attributes loop child runs to the child and aggregates iterations on the container", () => {
        const map = buildNodeTraceMap([
            childRun("c1", "f1", 0),
            childRun("c2", "f1", 0),
            childRun("c1", "f1", 1),
            childRun("c2", "f1", 1, { status: "failed", error: "broken" }),
            run("f1"), // the container's own run lands AFTER its children
        ]);

        expect(map.get("c1")?.runs).toHaveLength(2);
        expect(map.get("c2")?.status).toBe("failed");
        expect(map.get("f1")?.iterations).toBe(2);
        expect(map.get("f1")?.runs).toHaveLength(1);
    });

    it("keeps the iteration count when the container run itself is missing (failed mid-loop)", () => {
        const map = buildNodeTraceMap([
            childRun("c1", "f1", 0),
            childRun("c2", "f1", 0, { status: "failed" }),
        ]);
        expect(map.get("f1")?.iterations).toBe(1);
        expect(map.get("f1")?.runs).toHaveLength(0);
    });

    it("reflects a cancelled container run (cancellation mid-loop)", () => {
        const map = buildNodeTraceMap([
            childRun("c1", "f1", 0),
            run("f1", { status: "cancelled" }),
        ]);
        expect(map.get("f1")?.status).toBe("cancelled");
        expect(map.get("f1")?.iterations).toBe(1);
    });
});

describe("lastRunCanvasNodeId", () => {
    it("returns the canvas node of the last recorded run (child runs carry their real id)", () => {
        expect(lastRunCanvasNodeId([run("n1"), run("n2")])).toBe("n2");
        expect(lastRunCanvasNodeId([run("n1"), childRun("c2", "f1", 3)])).toBe("c2");
        expect(lastRunCanvasNodeId([])).toBeUndefined();
    });
});

describe("durations", () => {
    it("computes run durations and formats them compactly", () => {
        expect(runDurationMs(run("n1"))).toBe(1500);
        expect(runDurationMs(run("n1", { endedAt: undefined }))).toBeUndefined();

        expect(formatDurationMs(834)).toBe("834ms");
        expect(formatDurationMs(2500)).toBe("2.5s");
        expect(formatDurationMs(200_000)).toBe("3m 20s");
        expect(formatDurationMs(3_840_000)).toBe("1h 4m");
    });
});

describe("leftovers of a run that left records behind", () => {
    it("are unresolved while the job is flagged and no admin resolved it", () => {
        expect(hasUnresolvedLeftovers(undefined)).toBe(false);
        expect(hasUnresolvedLeftovers({})).toBe(false);
        expect(hasUnresolvedLeftovers({ compensationIncomplete: true })).toBe(true);
        expect(hasUnresolvedLeftovers({ compensationIncomplete: true, compensationResolvedAt: "2026-10-25T10:00:00.000Z" })).toBe(false);
    });

    it("lists the undos that failed per run, in trace order", () => {
        const at = "2026-10-25T10:00:00.000Z";
        expect(failedUndos([
            run("order", { logs: [{ level: "info", message: "compensated", at }] }),
            childRun("line", "loop", 0, { logs: [{ level: "error", message: "compensation failed: no permission", at }] }),
            run("dbg", { logs: [{ level: "info", message: "compensation failed: looks alike, but info", at }] }),
        ])).toEqual([{ nodeId: "line", message: "no permission" }]);
    });

    it("names the cause and what remained: the failed undos, or the records of a cancelled or crashed run", () => {
        const at = "2026-10-25T10:00:00.000Z";
        const nodeRuns = [run("line", { logs: [{ level: "error", message: "compensation failed: no permission", at }] })];
        expect(jobLeftovers({ nodeRuns })).toEqual({ cause: "undoFailed", items: [{ nodeId: "line", message: "no permission" }], omitted: 0 });
        expect(jobLeftovers({
            nodeRuns: [run("order"), run("gone")],
            leftovers: { cause: "cancelled", effects: [{ nodeId: "order", target: "Content__a__orders.1" }, { nodeId: "gone" }], omitted: 3 },
        })).toEqual({
            cause: "cancelled",
            items: [{ nodeId: "order", message: "Content__a__orders.1" }, { nodeId: "gone", message: "" }],
            omitted: 3,
        });
        expect(jobLeftovers({ nodeRuns: [], leftovers: { cause: "crashed", effects: [{ nodeId: "order" }] } }))
            .toEqual({ cause: "crashed", items: [{ nodeId: "order", message: "" }], omitted: 0 });
    });
});
