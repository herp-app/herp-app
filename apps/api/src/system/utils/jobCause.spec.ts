import { currentJobCause, runWithJobCause } from "./jobCause.js";

/**
 * @file Specs of the cause a running workflow job hands to what it does: inside a job's run the
 * job and its priority are known, across the async hops of a run, and outside of one nothing is.
 */

describe("jobCause", () => {

    it("knows the running job and its priority across async hops", async () => {
        const seen = await runWithJobCause({ job: "WorkflowJob.6b2200000000000000000001", background: true }, async () => {
            await new Promise<void>((resolve) => setTimeout(resolve, 2));
            return new Promise((resolve) => setImmediate(() => resolve(currentJobCause())));
        });

        expect(seen).toEqual({ job: "WorkflowJob.6b2200000000000000000001", background: true });
    });

    it("knows no job outside of a run", async () => {
        await runWithJobCause({ job: "WorkflowJob.6b2200000000000000000002", background: false }, async () => undefined);
        expect(currentJobCause()).toBeUndefined();
    });
});
