import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun } from "./types.js";
import TestSetup from "../../../../test/TestSetup.js";
import JobStore from "./JobStore.js";

const emptyContext = (): IJobContext => ({ trigger: {}, nodes: {}, vars: {}, workflow: {} });

const triggerRun = (): INodeRun => ({
    nodeId: "t1", nodeType: "workflow/trigger/manual", attempt: 1,
    status: "done", branch: "default", startedAt: new Date(), endedAt: new Date(), logs: [],
});

const workflowSnapshot = (name: string, extra: Partial<IWorkflow> = {}): IWorkflow => ({
    _hid: `Workflow.${name}0000000000000000`,
    type: "workflow",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name,
    label: name,
    ...extra,
} as IWorkflow);

describe("JobStore (atomic claiming on workflow__jobs)", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init(); // dropDatabase in afterEach removes indexes
    });
    afterEach(async () => { await test.afterEach(); });

    const createJob = (name: string, extra: Partial<IWorkflow> = {}) =>
        JobStore.getInstance().create({
            workflow: workflowSnapshot(name, extra),
            context: emptyContext(),
            triggerNodeRun: triggerRun(),
            triggeredByHid: "Content__system__users.60225da27a5b7d4bff0bf776",
        });

    it("claims pending jobs exactly once, oldest first", async () => {
        const first = await createJob("wfa");
        const second = await createJob("wfb");

        const claimA = await JobStore.getInstance().claimNext("runner-1");
        const claimB = await JobStore.getInstance().claimNext("runner-2");
        const claimC = await JobStore.getInstance().claimNext("runner-3");

        expect(claimA?._id).toBe(first._id);
        expect(claimA?.status).toBe("running");
        expect(claimA?.claimedBy).toBe("runner-1");
        expect(claimB?._id).toBe(second._id);
        expect(claimC).toBeUndefined();
    });

    it("heartbeat only succeeds for the claiming runner while running", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");

        expect(await JobStore.getInstance().heartbeat(job._id, "runner-1")).toBe(true);
        expect(await JobStore.getInstance().heartbeat(job._id, "runner-2")).toBe(false);

        await JobStore.getInstance().finish(job._id, "runner-1", "done", { context: emptyContext(), nodeRuns: [triggerRun()] });
        expect(await JobStore.getInstance().heartbeat(job._id, "runner-1")).toBe(false);
    });

    it("reclaims running jobs with a stale heartbeat back to pending", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");

        // Fresh heartbeat: nothing to reclaim.
        expect(await JobStore.getInstance().reclaimStale(60_000)).toBe(0);
        // Everything with a heartbeat older than "now" is stale.
        expect(await JobStore.getInstance().reclaimStale(-1)).toBe(1);

        const reclaimed = await JobStore.getInstance().getById(job._id);
        expect(reclaimed?.status).toBe("pending");
        expect(reclaimed?.claimedBy).toBeUndefined();
    });

    it("beginCompensation fences the sweep on the claim: running → compensating, then finish completes", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");

        expect(await JobStore.getInstance().beginCompensation(job._id, "runner-2")).toBe(false);
        expect(await JobStore.getInstance().beginCompensation(job._id, "runner-1")).toBe(true);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("compensating");
        // A compensating job is not claimable and not reclaimable.
        expect(await JobStore.getInstance().claimNext("runner-2")).toBeUndefined();
        expect(await JobStore.getInstance().reclaimStale(-1)).toBe(0);

        // finish() completes from "compensating" (the failure path's write).
        expect(await JobStore.getInstance().finish(job._id, "runner-1", "compensated", {
            context: emptyContext(), nodeRuns: [triggerRun()], error: "boom",
        })).toBe(true);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("compensated");
    });

    it("beginCompensation refuses after the job was reclaimed as stale", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        expect(await JobStore.getInstance().reclaimStale(-1)).toBe(1);

        // The stale runner must not sweep — and stays fenced out even after
        // another runner re-claims the job.
        expect(await JobStore.getInstance().beginCompensation(job._id, "runner-1")).toBe(false);
        const reclaimed = await JobStore.getInstance().claimNext("runner-2");
        expect(reclaimed?._id).toBe(job._id);
        expect(await JobStore.getInstance().beginCompensation(job._id, "runner-1")).toBe(false);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("running");
    });

    it("suspend parks the job unclaimed; wake makes it claimable again", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");

        await JobStore.getInstance().suspend(job._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "n1", reason: "userTask" },
        });
        expect(await JobStore.getInstance().claimNext("runner-1")).toBeUndefined();

        expect(await JobStore.getInstance().wake(job._id)).toBe(true);
        const claimed = await JobStore.getInstance().claimNext("runner-1");
        expect(claimed?._id).toBe(job._id);
        expect(claimed?.waitState).toBeUndefined();
    });

    it("cancellation request is visible to the engine poll", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1"); // running: flag only
        expect(await JobStore.getInstance().isCancellationRequested(job._id)).toBe(false);
        expect(await JobStore.getInstance().requestCancel(job._id)).toBe(true);
        expect(await JobStore.getInstance().isCancellationRequested(job._id)).toBe(true);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("running");
    });

    it("requestCancel terminally cancels pending and suspended jobs (no runner polls them)", async () => {
        const pending = await createJob("wfa");
        expect(await JobStore.getInstance().requestCancel(pending._id)).toBe(true);
        expect((await JobStore.getInstance().getById(pending._id))?.status).toBe("cancelled");
        // A cancelled job is not claimable anymore.
        expect(await JobStore.getInstance().claimNext("runner-1")).toBeUndefined();

        const suspended = await createJob("wfb");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().suspend(suspended._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "n1", reason: "userTask" },
        });
        expect(await JobStore.getInstance().requestCancel(suspended._id)).toBe(true);
        const record = await JobStore.getInstance().getById(suspended._id);
        expect(record?.status).toBe("cancelled");
        expect(record?.waitState).toBeUndefined();
    });

    it("suspend refuses atomically once cancellation is requested", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().requestCancel(job._id); // running: flag only

        const parked = await JobStore.getInstance().suspend(job._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "n1", reason: "userTask" },
        });
        expect(parked).toBe(false);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("running");
    });

    it("fences post-claim writes: a stale runner cannot corrupt the new claim", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().reclaimStale(-1);
        const reclaimed = await JobStore.getInstance().claimNext("runner-2");
        expect(reclaimed?.claimedBy).toBe("runner-2");

        // The stale runner's writes are all no-ops now.
        const staleArgs = { context: emptyContext(), nodeRuns: [triggerRun()] };
        expect(await JobStore.getInstance().saveProgress(job._id, "runner-1", staleArgs)).toBe(false);
        expect(await JobStore.getInstance().finish(job._id, "runner-1", "failed", { ...staleArgs, error: "stale" })).toBe(false);
        expect(await JobStore.getInstance().suspend(job._id, "runner-1", { ...staleArgs, waitState: { nodeId: "x", reason: "callback" } })).toBe(false);
        expect(await JobStore.getInstance().failPreservingProgress(job._id, "runner-1", "stale")).toBe(false);

        const current = await JobStore.getInstance().getById(job._id);
        expect(current?.status).toBe("running");
        expect(current?.claimedBy).toBe("runner-2");
        expect(current?.error).toBeUndefined();

        // The rightful owner's writes still work.
        expect(await JobStore.getInstance().saveProgress(job._id, "runner-2", staleArgs)).toBe(true);
    });

    it("re-claim after reclaim keeps the original startedAt (timeout window is stable)", async () => {
        const job = await createJob("wfa");
        const first = await JobStore.getInstance().claimNext("runner-1");
        const firstStartedAt = first!.startedAt!.getTime();
        await new Promise(resolve => setTimeout(resolve, 15));
        await JobStore.getInstance().reclaimStale(-1);
        const second = await JobStore.getInstance().claimNext("runner-2");
        expect(second!._id).toBe(job._id);
        expect(second!.startedAt!.getTime()).toBe(firstStartedAt);
    });

    it("resume requires the correlation token and delivers the payload one-shot", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().suspend(job._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "wait1", reason: "userTask", token: "secret-token" },
        });

        // Wrong/missing token: refused, job stays suspended.
        expect(await JobStore.getInstance().resume(job._id, { token: "wrong", payload: {} })).toBe(false);
        expect(await JobStore.getInstance().resume(job._id, { payload: {} })).toBe(false);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("suspended");

        // Correct token: pending with the resume channel set.
        expect(await JobStore.getInstance().resume(job._id, { token: "secret-token", payload: { answer: 42 } })).toBe(true);
        const woken = await JobStore.getInstance().getById(job._id);
        expect(woken?.status).toBe("pending");
        expect(woken?.resume).toEqual({ nodeId: "wait1", payload: { answer: 42 } });
        expect(woken?.waitState).toBeUndefined();

        // One-shot: consumed by the next persisted progress.
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().saveProgress(job._id, "runner-1", { context: emptyContext(), nodeRuns: [triggerRun()] });
        expect((await JobStore.getInstance().getById(job._id))?.resume).toBeUndefined();
    });

    it("refuses resume for token-less waits — only wakeDueDelays wakes delays", async () => {
        const job = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().suspend(job._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "delay1", reason: "delay", wakeAt: new Date(Date.now() + 60_000) },
        });

        expect(await JobStore.getInstance().resume(job._id, { payload: { evil: true } })).toBe(false);
        expect(await JobStore.getInstance().resume(job._id, { token: "anything", payload: {} })).toBe(false);
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("suspended");
    });

    it("suspend resets startedAt: waiting time is excluded from the timeout window", async () => {
        const job = await createJob("wfa");
        const first = await JobStore.getInstance().claimNext("runner-1");
        const firstStartedAt = first!.startedAt!.getTime();

        await JobStore.getInstance().suspend(job._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "wait1", reason: "userTask", token: "tok" },
        });
        expect((await JobStore.getInstance().getById(job._id))?.startedAt).toBeUndefined();

        await new Promise(resolve => setTimeout(resolve, 15));
        await JobStore.getInstance().resume(job._id, { token: "tok", payload: {} });
        const reclaimed = await JobStore.getInstance().claimNext("runner-1");
        // Fresh active segment: the timeout window restarts on wake.
        expect(reclaimed!.startedAt!.getTime()).toBeGreaterThan(firstStartedAt);
    });

    it("wakeDueDelays wakes only elapsed delay waits", async () => {
        const due = await createJob("wfa");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().suspend(due._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "delay1", reason: "delay", wakeAt: new Date(Date.now() - 1000) },
        });
        const future = await createJob("wfb");
        await JobStore.getInstance().claimNext("runner-1");
        await JobStore.getInstance().suspend(future._id, "runner-1", {
            context: emptyContext(), nodeRuns: [triggerRun()],
            waitState: { nodeId: "delay1", reason: "delay", wakeAt: new Date(Date.now() + 60_000) },
        });

        expect(await JobStore.getInstance().wakeDueDelays()).toBe(1);
        expect((await JobStore.getInstance().getById(due._id))?.status).toBe("pending");
        expect((await JobStore.getInstance().getById(due._id))?.resume?.nodeId).toBe("delay1");
        expect((await JobStore.getInstance().getById(future._id))?.status).toBe("suspended");
    });

    it("findActive scopes by workflow and concurrency key", async () => {
        await JobStore.getInstance().create({
            workflow: workflowSnapshot("wfa"), context: emptyContext(), triggerNodeRun: triggerRun(),
            concurrencyKey: "Content.A", triggeredByHid: "u1",
        });
        await JobStore.getInstance().create({
            workflow: workflowSnapshot("wfa"), context: emptyContext(), triggerNodeRun: triggerRun(),
            concurrencyKey: "Content.B", triggeredByHid: "u1",
        });

        const hid = workflowSnapshot("wfa")._hid.toString();
        expect((await JobStore.getInstance().findActive(hid)).length).toBe(2);
        expect((await JobStore.getInstance().findActive(hid, "Content.A")).length).toBe(1);
    });
});
