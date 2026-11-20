import { appErrorReason, appNodeIdempotencyKey } from "./AppNode.js";

/**
 * @file Unit specs of the app node's pure helpers: the app's error reason carried into the job
 * error and the idempotency key per job, node and loop iteration path.
 */

/** The app's reason is what an author can act on — it has to survive into the job error. */
describe("appErrorReason", () => {

    it("reads fastify's error body", () => {
        expect(appErrorReason({ statusCode: 500, error: "Internal Server Error", message: "Gotenberg at http://gotenberg:3000 is not reachable" }))
            .toBe("Gotenberg at http://gotenberg:3000 is not reachable");
    });

    it("falls back to an { error } body and to plain text", () => {
        expect(appErrorReason({ error: "Unknown file" })).toBe("Unknown file");
        expect(appErrorReason("template has no blocks\n")).toBe("template has no blocks");
    });

    it("says nothing for an unreadable body", () => {
        expect(appErrorReason(undefined)).toBeUndefined();
        expect(appErrorReason({ message: 42 })).toBeUndefined();
        expect(appErrorReason("   ")).toBeUndefined();
    });

    it("keeps a job error to one readable line", () => {
        const reason = appErrorReason({ message: "x".repeat(500) });

        expect(reason).toHaveLength(301);
        expect(reason?.endsWith("…")).toBe(true);
    });
});

/** Apps deduplicate side effects with the key — every pass of every loop level needs its own,
 *  and a re-run after a reclaim must reproduce it. */
describe("appNodeIdempotencyKey", () => {

    it("stays `<jobId>:<nodeId>` outside loops", () => {
        expect(appNodeIdempotencyKey("WorkflowJob.1", "render")).toBe("WorkflowJob.1:render");
        expect(appNodeIdempotencyKey("WorkflowJob.1", "render", [])).toBe("WorkflowJob.1:render");
    });

    it("appends every loop level as `<containerId>.<iteration>`, outermost first", () => {
        expect(appNodeIdempotencyKey("WorkflowJob.1", "plan", [{ containerId: "loop", iteration: 0 }]))
            .toBe("WorkflowJob.1:plan:loop.0");
        expect(appNodeIdempotencyKey("WorkflowJob.1", "plan", [
            { containerId: "positions", iteration: 3 },
            { containerId: "steps", iteration: 2 },
        ])).toBe("WorkflowJob.1:plan:positions.3:steps.2");
    });

    it("percent-encodes container ids, so each level stays one URL- and header-safe segment", () => {
        expect(appNodeIdempotencyKey("J", "n1", [{ containerId: "a:b/c d", iteration: 0 }])).toBe("J:n1:a%3Ab%2Fc%20d.0");
    });
});
