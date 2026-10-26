import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { ITriggerStateRecord } from "./TriggerStateStore.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "./NodeType.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import WorkflowRetentionService from "./WorkflowRetentionService.js";
import NodeTypeService from "./NodeTypeService.js";
import { WorkflowNodeType } from "./NodeType.js";
import { CreateContentNode } from "./nodes/CreateContentNode.js";
import { JobContext } from "./JobContext.js";
import type Workflow from "../Workflow.js";
import Engine from "./Engine.js";
import JobStore from "./JobStore.js";
import TriggerStateStore from "./TriggerStateStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import type User from "../../user/User.js";

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * @file Loop containers (ForEach/While subgraphs), best-effort compensation (failed →
 * compensated, loop-body creates included) and job/trigger-state retention, end to end.
 */

/** Always-failing node — triggers the compensation sweep deterministically. */
class FailNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/fail", group: "utility", label: "Fail",
    };
    public async execute(): Promise<INodeOutcome> {
        throw new Error("boom");
    }
}

/** Always-suspending node — pins the no-suspend-in-subgraph contract. */
class SuspendNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/suspend", group: "utility", label: "Suspend",
    };
    public async execute(): Promise<INodeOutcome> {
        return { suspend: { reason: "callback", token: "test-token" } };
    }
}

/** Sleeps `inputs.ms` — lets a loop body outlive the job deadline. */
class SleepNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/sleep", group: "utility", label: "Sleep",
    };
    public async execute({ inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        await new Promise(resolve => setTimeout(resolve, Number(inputs.ms) || 0));
        return { outputs: {} };
    }
}

/** Requests cancellation of its OWN job — pins the cancel-mid-loop path. */
class CancelSelfNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/cancelSelf", group: "utility", label: "Cancel self",
    };
    public async execute({ jobId }: INodeExecuteArgs): Promise<INodeOutcome> {
        await JobStore.getInstance().requestCancel(jobId);
        return { outputs: {} };
    }
}

/** Simulates a mid-execution reclaim (stale runner) and THEN fails — the
 *  fenced compensation must refuse to touch the reclaimed job's records. */
class ReclaimThenFailNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/reclaimThenFail", group: "utility", label: "Reclaim then fail",
    };
    public async execute(): Promise<INodeOutcome> {
        await JobStore.getInstance().reclaimStale(-1);
        throw new Error("boom after reclaim");
    }
}

/**
 * Phase-6 milestone: loop containers (ForEach/While subgraphs), best-effort
 * compensation (failed → compensated) and job/trigger-state retention.
 */
describe("Loop containers, compensation and retention e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "loops" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "records",
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        NodeTypeService.getInstance().register(new FailNode());
        NodeTypeService.getInstance().register(new SuspendNode());
        NodeTypeService.getInstance().register(new SleepNode());
        NodeTypeService.getInstance().register(new CancelSelfNode());
        NodeTypeService.getInstance().register(new ReclaimThenFailNode());
        await JobStore.getInstance().init();
        await TriggerStateStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
        await TriggerStateStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
    }

    async function createWorkflow(definition: Pick<IWorkflow, "nodes" | "edges">): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `loopwf${counter++}`,
            label: "Loop workflow",
            ...definition,
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    async function runWorkflow(workflowHid: string, data: Record<string, unknown>, user: User): Promise<string> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data,
        });
        await RunnerHost.getInstance().drainOnce();
        return job!._id;
    }

    // ── ForEach ─────────────────────────────────────────────────────────

    it("forEach iterates the body once per item with a fresh child scope and collects results", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "loop", nodeType: "workflow/logic/forEach",
                    config: { collect: "{{context(nodes:pick/value)}}" },
                    inputs: { items: "{{context(trigger:data/items)}}" },
                },
                // Body: publishes the loop item, then writes a CHILD var.
                {
                    id: "pick", nodeType: "workflow/utility/value", parent: "loop",
                    inputs: { value: "{{context(loop:item)}}", index: "{{context(loop:index)}}" },
                },
                {
                    id: "setv", nodeType: "workflow/utility/variables", parent: "loop",
                    inputs: { bodyVar: "{{context(loop:index)}}" },
                },
            ],
            edges: [
                { from: "start", to: "loop" },
                { from: "pick", to: "setv" },
            ],
        });

        const jobId = await runWorkflow(workflowHid, { items: ["a", "b", "c"] }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        expect(done?.context.nodes.loop).toEqual({ iterations: 3, results: ["a", "b", "c"] });
        // Child publications stay in the child scope — never in the job context.
        expect(done?.context.nodes.pick).toBeUndefined();
        // The body's Variables node wrote CHILD vars only — parent vars untouched.
        expect(done?.context.vars).toEqual({});
        // Trace structure (child runs carry their REAL node id plus
        // containerId/iteration, in execution order, before the container's
        // own run).
        expect(done?.nodeRuns.map(r => [r.nodeId, r.containerId, r.iteration])).toEqual([
            ["start", undefined, undefined],
            ["pick", "loop", 0], ["setv", "loop", 0],
            ["pick", "loop", 1], ["setv", "loop", 1],
            ["pick", "loop", 2], ["setv", "loop", 2],
            ["loop", undefined, undefined],
        ]);
    });

    it("forEach fails loudly on a non-array items input", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "pick", nodeType: "workflow/utility/value", parent: "loop", inputs: { value: "{{context(loop:item)}}" } },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: "not-an-array" }, user);
        const failed = await JobStore.getInstance().getById(jobId);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("requires an array");
    });

    it("forEach fails loudly when items exceed maxIterations (no silent cap)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "loop", nodeType: "workflow/logic/forEach",
                    config: { maxIterations: 2 },
                    inputs: { items: "{{context(trigger:data/items)}}" },
                },
                { id: "pick", nodeType: "workflow/utility/value", parent: "loop", inputs: { value: "{{context(loop:item)}}" } },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: [1, 2, 3] }, user);
        const failed = await JobStore.getInstance().getById(jobId);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("exceeding the iteration limit of 2");
    });

    // ── While ───────────────────────────────────────────────────────────

    it("while re-evaluates context-root conditions per iteration and persists body vars across iterations", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                // Seed the counter in PARENT vars: the child scope reads
                // through to it until the body's local write overlays it.
                { id: "seed", nodeType: "workflow/utility/variables", inputs: { count: 0 } },
                {
                    id: "w", nodeType: "workflow/logic/while",
                    // Context-first conditions: the field key is a context
                    // path evaluated against the CHILD scope per iteration.
                    config: { conditions: { "vars.count": { $ne: 2 } } },
                },
                // Body: counter via a Variables node (persists across
                // iterations in the ONE while child scope).
                {
                    id: "inc", nodeType: "workflow/utility/variables", parent: "w",
                    inputs: { count: "{{context(loop:index)}}" },
                },
            ],
            edges: [
                { from: "start", to: "seed" },
                { from: "seed", to: "w" },
            ],
        });

        const jobId = await runWorkflow(workflowHid, {}, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        // count: 0 (seed) → body writes 0, 1, 2 → condition count=2 stops.
        expect(done?.context.nodes.w).toEqual({ iterations: 3 });
        // The body wrote the CHILD scope only — the parent seed is untouched.
        expect(done?.context.vars).toEqual({ count: 0 });
        expect(done?.nodeRuns.map(r => [r.nodeId, r.containerId, r.iteration])).toEqual([
            ["start", undefined, undefined],
            ["seed", undefined, undefined],
            ["inc", "w", 0], ["inc", "w", 1], ["inc", "w", 2],
            ["w", undefined, undefined],
        ]);
        // Trace inputs on the container run: everything each per-iteration
        // evaluation looked at, keyed by iteration index — the final
        // non-matching evaluation included. Evaluations happen BEFORE the
        // body pass, so they observe the previous pass's write.
        expect(done?.nodeRuns.find(r => r.nodeId === "w")?.inputs).toEqual({
            "0": { "vars.count": 0 },
            "1": { "vars.count": 0 },
            "2": { "vars.count": 1 },
            "3": { "vars.count": 2 },
        });
    });

    it("loop-child decision runs record their inspected loop-scope values as inputs", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                {
                    id: "check", nodeType: "workflow/logic/if", parent: "loop",
                    config: { conditions: { "loop.index": { $gte: 1 } } },
                },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: ["a", "b"] }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        const checkRuns = done?.nodeRuns.filter(r => r.nodeId === "check" && r.containerId === "loop") ?? [];
        expect(checkRuns.map(r => [r.iteration, r.branch, r.inputs])).toEqual([
            [0, "false", { "loop.index": 0 }],
            [1, "true", { "loop.index": 1 }],
        ]);
    });

    it("while fails loudly when the condition still matches at maxIterations", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "w", nodeType: "workflow/logic/while",
                    // Empty conditions match everything — never terminates.
                    config: { conditions: {}, maxIterations: 3 },
                },
                { id: "noop", nodeType: "workflow/utility/value", parent: "w", inputs: { tick: "{{context(loop:index)}}" } },
            ],
            edges: [{ from: "start", to: "w" }],
        });

        const jobId = await runWorkflow(workflowHid, {}, user);
        const failed = await JobStore.getInstance().getById(jobId);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("exceeded the iteration limit of 3");
        // Exactly maxIterations body passes ran before the loud stop.
        expect(failed?.nodeRuns.filter(r => r.containerId === "w").length).toBe(3);
    });

    // ── Subgraph contracts ──────────────────────────────────────────────

    it("fails the container when a body node suspends (not supported in subgraphs)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "wait", nodeType: "workflow/test/suspend", parent: "loop" },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: [1] }, user);
        const failed = await JobStore.getInstance().getById(jobId);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("suspending nodes inside loop containers are not supported");
        // The child's suspended attempt is visible in the trace.
        const waitRun = failed?.nodeRuns.find(r => r.nodeId === "wait" && r.containerId === "loop" && r.iteration === 0);
        expect(waitRun?.status).toBe("suspended");
    });

    it("fails a forEach when the job deadline expires between iterations (no endless loop past the timeout)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "slow", nodeType: "workflow/test/sleep", parent: "loop", inputs: { ms: 250 } },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        // Manual claim so the deadline can be placed INSIDE the container's
        // execution window: the main loop's check passes (150ms left), the
        // first iteration sleeps past it, the second must abort.
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { items: [1, 2] },
        });
        const claimed = await JobStore.getInstance().claimNext("loops-runner");
        expect(claimed?._id).toBe(job!._id);
        await Engine.getInstance().executeJob({
            ...claimed!,
            timeoutSeconds: 60,
            startedAt: new Date(Date.now() - 60_000 + 150),
        }, "loops-runner");

        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toMatch(/timed out/);
        // Exactly one iteration ran — the loop did not continue past the deadline.
        expect(failed?.nodeRuns.filter(r => r.containerId === "loop").length).toBe(1);
    });

    it("records the container run as cancelled (not failed) when cancellation arrives mid-loop", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "stop", nodeType: "workflow/test/cancelSelf", parent: "loop" },
            ],
            edges: [{ from: "start", to: "loop" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: [1, 2] }, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("cancelled");
        const containerRun = job?.nodeRuns.find(r => r.nodeId === "loop");
        expect(containerRun?.status).toBe("cancelled");
        expect(containerRun?.error).toBeUndefined();
        // The first iteration ran; the abort happened before the second.
        expect(job?.nodeRuns.filter(r => r.containerId === "loop").length).toBe(1);
    });

    // ── Compensation ────────────────────────────────────────────────────

    it("compensates a created record on job failure and finishes as compensated", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "loops", entity: "records" },
                    inputs: { content: { label: "compensate me" } },
                },
                { id: "val", nodeType: "workflow/utility/value", inputs: { ok: true } },
                { id: "boom", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "val" },
                { from: "val", to: "boom" },
            ],
        });

        const jobId = await runWorkflow(workflowHid, {}, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("compensated");
        // The failure cause stays on the job.
        expect(job?.error).toContain('Node "boom" failed: boom');
        // The compensation attempt is logged on the create node's run.
        const makeRun = job?.nodeRuns.find(r => r.nodeId === "make");
        expect(makeRun?.logs.map(l => l.message)).toContain("compensated");
        // The created record is gone again.
        const remaining = await ContentResolver.getInstance().findContent({
            user, bundle: "loops", entity: "records",
        });
        expect(remaining.data).toHaveLength(0);
    });

    it("compensates loop-body creates too: child records are deleted, job finishes compensated", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "loop", nodeType: "workflow/logic/forEach",
                    inputs: { items: "{{context(trigger:data/items)}}" },
                },
                {
                    id: "make", nodeType: "workflow/data/create", parent: "loop",
                    config: { bundle: "loops", entity: "records" },
                    inputs: { content: { label: "{{context(loop:item)}}" } },
                },
                { id: "boom", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "loop" },
                { from: "loop", to: "boom" },
            ],
        });

        const jobId = await runWorkflow(workflowHid, { items: ["a", "b"] }, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("compensated");
        expect(job?.error).toContain('Node "boom" failed: boom');
        // Every loop-body create was undone (their undo data lives on the run's
        // compensation snapshot — the child scope is discarded after the loop).
        const makeRuns = job?.nodeRuns.filter(r => r.nodeId === "make" && r.containerId === "loop") ?? [];
        expect(makeRuns).toHaveLength(2);
        for (const run of makeRuns) {
            // Recorded although the job is not in debug mode — the created record's identity only.
            expect(Object.keys(run.compensation ?? {})).toEqual(["content"]);
            expect(run.outputs).toBeUndefined();
            expect(run.logs.map(l => l.message)).toContain("compensated");
        }
        const remaining = await ContentResolver.getInstance().findContent({
            user, bundle: "loops", entity: "records",
        });
        expect(remaining.data).toHaveLength(0);
    });

    it("refuses to compensate once the claim was reclaimed (fenced sweep — no deleteContent)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const deleteContent = test.spy(ContentResolver.getInstance(), "deleteContent");

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "loops", entity: "records" },
                    inputs: { content: { label: "keep me" } },
                },
                { id: "boom", nodeType: "workflow/test/reclaimThenFail" },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "boom" },
            ],
        });

        // Manual claim + single execution (no drain): the failing node steals
        // the claim first — the stale runner must NOT sweep afterwards.
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: {},
        });
        const claimed = await JobStore.getInstance().claimNext("loops-runner");
        expect(claimed?._id).toBe(job!._id);
        await Engine.getInstance().executeJob(claimed!, "loops-runner");

        // beginCompensation was fenced out: nothing was deleted, no
        // "compensated" log, and the reclaimed job stays with its new owner
        // pool (pending) instead of being finished by the stale runner.
        expect(deleteContent).not.toHaveBeenCalled();
        const record = await JobStore.getInstance().getById(job!._id);
        expect(record?.status).toBe("pending");
        const remaining = await ContentResolver.getInstance().findContent({
            user, bundle: "loops", entity: "records",
        });
        expect(remaining.data).toHaveLength(1);
    });

    it("finishes failed with a compensation-failed log when the undo itself fails", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "loops", entity: "records" },
                    inputs: { content: { label: "cannot undo" } },
                },
                { id: "boom", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "boom" },
            ],
        });

        // The undo delete is refused (e.g. permissions/tenant/DB hiccup).
        test.spy(ContentResolver.getInstance(), "deleteContent")
            .mockRejectedValue(new Error("undo refused"));

        const jobId = await runWorkflow(workflowHid, {}, user);
        const job = await JobStore.getInstance().getById(jobId);

        // No compensation succeeded → failed, not compensated.
        expect(job?.status).toBe("failed");
        expect(job?.error).toContain('Node "boom" failed: boom');
        const makeRun = job?.nodeRuns.find(r => r.nodeId === "make");
        expect(makeRun?.logs.some(l => l.message === "compensation failed: undo refused")).toBe(true);
        // The record is still there — nothing was undone.
        const remaining = await ContentResolver.getInstance().findContent({
            user, bundle: "loops", entity: "records",
        });
        expect(remaining.data).toHaveLength(1);
    });

    it("compensate deletes under the CREATED record's tenant, falling back to the trigger tenant", async () => {
        const user = privilegedUser();
        const deleteContent = test.spy(ContentResolver.getInstance(), "deleteContent").mockResolvedValue(true);
        const node = new CreateContentNode();
        const compensateArgs = (content: Record<string, unknown>) => ({
            workflow: {} as unknown as Workflow,
            node: { id: "make", nodeType: "workflow/data/create" },
            config: { bundle: "loops", entity: "records" },
            outputs: { content },
            context: new JobContext({ trigger: { tenant: "trigger-tenant" }, nodes: {}, vars: {}, workflow: {} }),
            user,
            jobId: "WorkflowJob.000000000000000000000001",
            log: () => undefined,
        });

        // execute() may have written into an explicit tenant — the undo must
        // target THAT tenant, not the trigger's ambient one.
        await node.compensate(compensateArgs({ _hid: "Content__loops__records.aaaaaaaaaaaaaaaaaaaaaaaa", tenant: "record-tenant" }));
        expect(deleteContent.mock.calls[0][0]).toMatchObject({ tenant: "record-tenant" });

        // Records without an own tenant fall back to the trigger tenant.
        await node.compensate(compensateArgs({ _hid: "Content__loops__records.bbbbbbbbbbbbbbbbbbbbbbbb" }));
        expect(deleteContent.mock.calls[1][0]).toMatchObject({ tenant: "trigger-tenant" });
    });

    // ── Retention ───────────────────────────────────────────────────────

    it("retention purges old finished jobs and trigger states of deleted workflows", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        // A live workflow whose trigger state must SURVIVE the sweep.
        const existingHid = await createWorkflow({
            nodes: [{ id: "start", nodeType: "workflow/trigger/manual" }],
            edges: [],
        });

        const context: IJobContext = { trigger: {}, nodes: {}, vars: {}, workflow: {} };
        const triggerRun = (): INodeRun => ({
            nodeId: "start", nodeType: "workflow/trigger/manual", attempt: 1,
            status: "done", branch: "default", startedAt: new Date(), endedAt: new Date(), logs: [],
        });
        const snapshot = WorkflowConfigService.getInstance().getWorkflowById(existingHid)!.cloneValues();
        const createJob = () => JobStore.getInstance().create({
            workflow: snapshot, context, triggerNodeRun: triggerRun(),
            triggeredByHid: user._hid.toString(),
        });

        const OLD = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000); // 40 days > default 30
        const jobs = MongoAdapter.getInstance().getNativeDb().collection<IWorkflowJobRecord>("workflow__jobs");

        const oldDone = await createJob();
        await jobs.updateOne({ _id: oldDone._id }, { $set: { status: "done", endedAt: OLD } });
        const oldFailed = await createJob();
        await jobs.updateOne({ _id: oldFailed._id }, { $set: { status: "failed", endedAt: OLD } });
        const freshDone = await createJob();
        await jobs.updateOne({ _id: freshDone._id }, { $set: { status: "done", endedAt: new Date() } });
        const oldRunning = await createJob();
        await jobs.updateOne({ _id: oldRunning._id }, { $set: { status: "running", createdAt: OLD, claimHeartbeat: OLD } });

        // Trigger states: one for the live workflow, one orphaned (its
        // workflow was deleted and the delete-time cleanup was missed).
        await TriggerStateStore.getInstance().tryMarkFired({
            workflowHid: existingHid, nodeId: "q1", contentHid: "Content__loops__records.aaaaaaaaaaaaaaaaaaaaaaaa",
        });
        await TriggerStateStore.getInstance().tryMarkFired({
            workflowHid: "Workflow.000000000000000000000000", nodeId: "q1",
            contentHid: "Content__loops__records.bbbbbbbbbbbbbbbbbbbbbbbb",
        });

        const result = await WorkflowRetentionService.getInstance().purge();
        expect(result.purgedJobs).toBe(2);
        expect(result.purgedTriggerStates).toBe(1);

        const remaining = await JobStore.getInstance().list({});
        expect(remaining.map(j => j._id).sort()).toEqual([freshDone._id, oldRunning._id].sort());

        const states = await MongoAdapter.getInstance().getNativeDb()
            .collection<ITriggerStateRecord>("workflow__triggerState").find({}).toArray();
        expect(states).toHaveLength(1);
        expect(states[0].workflowHid).toBe(existingHid);
    });
});
