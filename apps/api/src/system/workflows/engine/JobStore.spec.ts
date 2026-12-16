import { jest } from "@jest/globals";
import type { WorkflowPriority } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun } from "./types.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import TestSetup from "../../../../test/TestSetup.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";

/**
 * @file Specs of the `workflow__jobs` store: atomic claiming, heartbeat and stale reclaim, the
 * fenced compensation transition and terminal writes, suspend/resume delivery, cancellation, the
 * once-guard query (including the unresolved leftovers of an incomplete compensation, and of a
 * job cancelled while waiting or crashed while running after taking effect), their admin
 * resolution and retention, and the priority of a job: normal jobs are claimed before background
 * jobs, a runner without a free background slot leaves them waiting. The run list counts the jobs
 * per status and lists them as summaries without trace and context.
 */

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
        // The leftovers of a cancel or crash ask the registry which runs took effect.
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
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

    describe("leftovers of an incomplete compensation", () => {
        const RECORD = "Content__a__orders.62fdfc4ef03c9f6631ad5b8f";

        /** A claimed job of a once-trigger ("t1") for RECORD, inside its compensation sweep. */
        async function compensatingJob(): Promise<string> {
            const job = await JobStore.getInstance().create({
                workflow: workflowSnapshot("wfa"),
                context: { ...emptyContext(), trigger: { contentId: RECORD } },
                triggerNodeRun: triggerRun(),
                triggeredByHid: "u1",
            });
            await JobStore.getInstance().claimNext("runner-1");
            expect(await JobStore.getInstance().beginCompensation(job._id, "runner-1")).toBe(true);
            return job._id;
        }

        const block = () => JobStore.getInstance().findBlockingJobForTrigger(workflowSnapshot("wfa")._hid.toString(), "t1", RECORD);

        it("a compensated or failed job blocks only while its flagged leftovers are unresolved", async () => {
            const store = JobStore.getInstance();
            const recordContext = () => ({ ...emptyContext(), trigger: { contentId: RECORD } });
            const clean = await compensatingJob();
            await store.finish(clean, "runner-1", "compensated", { context: recordContext(), nodeRuns: [triggerRun()] });
            // A fully compensated job never blocks.
            expect(await block()).toBeUndefined();

            const id = await compensatingJob();
            expect(await block()).toEqual({ jobId: id, reason: "ran" });
            await store.finish(id, "runner-1", "failed", {
                context: recordContext(), nodeRuns: [triggerRun()], error: "boom", compensationIncomplete: true,
            });
            expect((await store.getById(id))?.compensationIncomplete).toBe(true);
            expect(await block()).toEqual({ jobId: id, reason: "leftovers" });

            expect(await store.resolveCompensation(clean, "u2")).toBe(false);
            expect(await store.resolveCompensation(id, "u2")).toBe(true);
            expect(await store.resolveCompensation(id, "u2")).toBe(false);
            expect(await block()).toBeUndefined();
            expect((await store.getById(id))?.compensationResolvedByHid).toBe("u2");
        });

        it("retention keeps unresolved leftovers and purges them once resolved", async () => {
            const store = JobStore.getInstance();
            const id = await compensatingJob();
            await store.finishPreservingProgress(id, "runner-1", "compensated", "boom", true);
            const later = new Date(Date.now() + 60_000);

            expect(await store.purgeFinished(later)).toBe(0);
            await store.resolveCompensation(id, "u2");
            expect(await store.purgeFinished(later)).toBe(1);
        });

        it("a crash inside the sweep flags the job, a crash before it does not", async () => {
            const store = JobStore.getInstance();
            const interrupted = await compensatingJob();
            expect(await store.failPreservingProgress(interrupted, "runner-1", "runner crashed")).toBe(true);
            const crashed = await store.getById(interrupted);
            expect(crashed?.status).toBe("failed");
            expect(crashed?.compensationIncomplete).toBe(true);
            expect(crashed?.claimedBy).toBeUndefined();

            const running = await createJob("wfb");
            await store.claimNext("runner-1");
            expect(await store.failPreservingProgress(running._id, "runner-1", "runner crashed")).toBe(true);
            const failed = await store.getById(running._id);
            expect(failed?.status).toBe("failed");
            expect(failed?.compensationIncomplete).toBeUndefined();
            expect(failed?.leftovers).toBeUndefined();
            // Fenced: a runner without the claim writes nothing.
            expect(await store.failPreservingProgress(running._id, "runner-2", "late")).toBe(false);
        });

        const ORDER = "Content__a__orders.62fdfc4ef03c9f6631ad5b90";
        /** A persisted Create run: the record exists, its undo data names it. */
        const createdOrder = (): INodeRun => ({
            nodeId: "order", nodeType: "workflow/data/create", attempt: 1, status: "done",
            startedAt: new Date(), endedAt: new Date(), logs: [], compensation: { content: { _hid: ORDER } },
        });

        /** A once-trigger job for RECORD, claimed and running with the given persisted runs. */
        async function runningJob(nodeRuns: INodeRun[]): Promise<string> {
            const job = await JobStore.getInstance().create({
                workflow: workflowSnapshot("wfa"),
                context: { ...emptyContext(), trigger: { contentId: RECORD } },
                triggerNodeRun: triggerRun(),
                triggeredByHid: "u1",
            });
            await JobStore.getInstance().claimNext("runner-1");
            await JobStore.getInstance().saveProgress(job._id, "runner-1", { context: { ...emptyContext(), trigger: { contentId: RECORD } }, nodeRuns });
            return job._id;
        }

        it("a crash while running keeps the persisted effects as leftovers and blocks the record", async () => {
            const store = JobStore.getInstance();
            const id = await runningJob([triggerRun(), createdOrder()]);
            expect(await store.failPreservingProgress(id, "runner-1", "engine exploded")).toBe(true);

            const crashed = await store.getById(id);
            expect(crashed?.status).toBe("failed");
            expect(crashed?.error).toBe("engine exploded");
            expect(crashed?.compensationIncomplete).toBe(true);
            expect(crashed?.leftovers).toEqual({ cause: "crashed", effects: [{ nodeId: "order", target: ORDER }] });
            // The persisted progress stays untouched.
            expect(crashed?.nodeRuns.map(r => r.nodeId)).toEqual(["t1", "order"]);
            expect(await block()).toEqual({ jobId: id, reason: "leftovers" });

            expect(await store.resolveCompensation(id, "u2")).toBe(true);
            expect(await block()).toBeUndefined();
        });

        it("cancelling a waiting job that took effect keeps its effects as leftovers, without effects it stays retryable", async () => {
            const store = JobStore.getInstance();
            const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
            try {
                const waiting = await runningJob([triggerRun(), createdOrder()]);
                await store.suspend(waiting, "runner-1", {
                    context: { ...emptyContext(), trigger: { contentId: RECORD } },
                    nodeRuns: [triggerRun(), createdOrder()],
                    waitState: { nodeId: "ask", reason: "userTask", token: "tok" },
                });
                expect(await store.requestCancel(waiting)).toBe(true);
                const cancelled = await store.getById(waiting);
                expect(cancelled?.status).toBe("cancelled");
                expect(cancelled?.waitState).toBeUndefined();
                expect(cancelled?.error).toBeUndefined();
                expect(cancelled?.compensationIncomplete).toBe(true);
                expect(cancelled?.leftovers).toEqual({ cause: "cancelled", effects: [{ nodeId: "order", target: ORDER }] });
                expect(await block()).toEqual({ jobId: waiting, reason: "leftovers" });
                expect(log.mock.calls.map(([entry]) => entry)).toContainEqual(expect.objectContaining({
                    variant: "error",
                    message: expect.stringContaining(`job ${waiting} was cancelled after it created records that were not undone`),
                    details: expect.stringContaining(`stays blocked for ${RECORD}
node "order": ${ORDER}`),
                }));
                // Retention keeps it until resolved.
                expect(await store.purgeFinished(new Date(Date.now() + 60_000))).toBe(0);
                await store.resolveCompensation(waiting, "u2");
                expect(await block()).toBeUndefined();

                // A pending job without effects: plain cancelled, nothing blocks.
                const pending = await JobStore.getInstance().create({
                    workflow: workflowSnapshot("wfa"),
                    context: { ...emptyContext(), trigger: { contentId: RECORD } },
                    triggerNodeRun: triggerRun(),
                    triggeredByHid: "u1",
                });
                log.mockClear();
                expect(await store.requestCancel(pending._id)).toBe(true);
                const plain = await store.getById(pending._id);
                expect(plain?.status).toBe("cancelled");
                expect(plain?.compensationIncomplete).toBeUndefined();
                expect(plain?.leftovers).toBeUndefined();
                expect(await block()).toBeUndefined();
                expect(log).not.toHaveBeenCalled();
            } finally {
                log.mockRestore();
            }
        });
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

    describe("priority", () => {
        const createWithPriority = (name: string, priority: WorkflowPriority) =>
            JobStore.getInstance().create({
                workflow: workflowSnapshot(name), context: emptyContext(), triggerNodeRun: triggerRun(),
                triggeredByHid: "u1", priority,
            });

        it("claims a waiting normal job before an older background job, the background job once no normal one waits", async () => {
            const background = await createWithPriority("wfa", "background");
            const normal = await createWithPriority("wfb", "normal");

            expect(background.priority).toBe("background");
            expect((await JobStore.getInstance().claimNext("runner-1"))?._id).toBe(normal._id);
            expect((await JobStore.getInstance().claimNext("runner-1"))?._id).toBe(background._id);
        });

        it("leaves background jobs waiting for a runner without a free background slot", async () => {
            const background = await createWithPriority("wfa", "background");

            expect(await JobStore.getInstance().claimNext("runner-1", [], { background: false })).toBeUndefined();
            expect((await JobStore.getInstance().getById(background._id))?.status).toBe("pending");
        });

        it("counts a job stored without a priority as normal", async () => {
            const background = await createWithPriority("wfa", "background");
            const legacy = await createJob("wfb");
            await MongoAdapter.getInstance().getNativeDb().collection<{ _id: string }>("workflow__jobs")
                .updateOne({ _id: legacy._id }, { $unset: { priority: "" } });

            expect(legacy.priority).toBe("normal");
            expect((await JobStore.getInstance().claimNext("runner-1", [], { background: false }))?._id).toBe(legacy._id);
            expect((await JobStore.getInstance().getById(background._id))?.status).toBe("pending");
        });

        it("raises a waiting background job to normal, never one that runs", async () => {
            const waiting = await createWithPriority("wfa", "background");
            const running = await createWithPriority("wfb", "background");
            await JobStore.getInstance().claimNext("runner-1", [waiting._id]);

            expect(await JobStore.getInstance().raisePriority(waiting._id)).toBe(true);
            expect(await JobStore.getInstance().raisePriority(running._id)).toBe(false);
            expect((await JobStore.getInstance().getById(waiting._id))?.priority).toBe("normal");
            expect((await JobStore.getInstance().getById(running._id))?.priority).toBe("background");
        });
    });

    describe("run list", () => {
        it("counts the jobs per status, every status present, for all workflows or one", async () => {
            const running = await createJob("wfa");
            expect((await JobStore.getInstance().claimNext("runner-1"))?._id).toBe(running._id);
            const pending = await createJob("wfa");
            const done = await createJob("wfb");
            expect((await JobStore.getInstance().claimNext("runner-1", [pending._id]))?._id).toBe(done._id);
            await JobStore.getInstance().finish(done._id, "runner-1", "done", { context: emptyContext(), nodeRuns: [triggerRun()] });

            expect(await JobStore.getInstance().countByStatus({})).toEqual({
                pending: 1, running: 1, suspended: 0, compensating: 0,
                done: 1, failed: 0, cancelled: 0, compensated: 0,
            });
            expect(await JobStore.getInstance().countByStatus({ workflowHid: String(running.workflowHid) })).toEqual({
                pending: 1, running: 1, suspended: 0, compensating: 0,
                done: 0, failed: 0, cancelled: 0, compensated: 0,
            });
        });

        it("lists summaries newest first with the total, paged by skip and limit", async () => {
            const first = await createJob("wfa");
            const second = await createJob("wfb");
            const third = await createJob("wfa");

            const page = await JobStore.getInstance().listSummaries({}, { limit: 2, skip: 0 });
            expect(page.total).toBe(3);
            expect(page.data.map((job) => job._id)).toEqual([third._id, second._id]);
            const next = await JobStore.getInstance().listSummaries({}, { limit: 2, skip: 2 });
            expect(next.data.map((job) => job._id)).toEqual([first._id]);

            const ofWfa = await JobStore.getInstance().listSummaries({ workflowHid: first.workflowHid, status: "pending" }, { limit: 10, skip: 0 });
            expect(ofWfa.total).toBe(2);
            expect(ofWfa.data.map((job) => job._id)).toEqual([third._id, first._id]);
        });

        it("leaves the trace, the context and the snapshot out and names the settings the run had", async () => {
            const job = await JobStore.getInstance().create({
                workflow: workflowSnapshot("wfa", { concurrency: { policy: "queue", key: "{{trigger.contentId}}" }, debug: true, timeout: 120 }),
                context: { ...emptyContext(), trigger: { contentId: "Content__x__y.1" } },
                triggerNodeRun: triggerRun(),
                concurrencyKey: "Content__x__y.1",
                triggeredByHid: "u1",
                priority: "background",
            });
            await JobStore.getInstance().claimNext("runner-1");
            await JobStore.getInstance().suspend(job._id, "runner-1", {
                context: emptyContext(), nodeRuns: [triggerRun()],
                waitState: { nodeId: "n1", reason: "callback", token: "secret-token", payload: { big: "data" } },
            });

            const [summary] = (await JobStore.getInstance().listSummaries({}, { limit: 1, skip: 0 })).data;
            expect(summary).toMatchObject({
                _id: job._id,
                workflowHid: job.workflowHid,
                workflowName: "wfa",
                status: "suspended",
                priority: "background",
                concurrencyPolicy: "queue",
                concurrencyKey: "Content__x__y.1",
                debug: true,
                timeoutSeconds: 120,
                triggeredByHid: "u1",
                waitState: { nodeId: "n1", reason: "callback" },
            });
            expect(summary).not.toHaveProperty("nodeRuns");
            expect(summary).not.toHaveProperty("context");
            expect(summary).not.toHaveProperty("workflowSnapshot");
            expect(summary.waitState).not.toHaveProperty("token");
            expect(summary.waitState).not.toHaveProperty("payload");
            expect(summary.createdAt).toBeInstanceOf(Date);
        });
    });
});
