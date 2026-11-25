import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { ITriggerStateRecord } from "./TriggerStateStore.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "./NodeType.js";
import type { IAppNodeRequest, IWorkflowNode } from "herp-types";
import { formatWorkflowIterationPath } from "herp-types";
import Axios from "axios";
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
import { AppNode } from "./nodes/AppNode.js";
import { JobContext } from "./JobContext.js";
import { OMITTED_KEY, TRACE_JOB_BUDGET_BYTES, TraceSnapshotBudget } from "./jobStateSize.js";
import type Workflow from "../Workflow.js";
import Engine from "./Engine.js";
import JobStore from "./JobStore.js";
import TriggerStateStore from "./TriggerStateStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import type User from "../../user/User.js";

/**
 * @file End-to-end specs of loop containers (ForEach/While, nested up to three levels), the
 * subgraph contracts (no suspend, deadline, cancellation, per-job execution cap, runtime depth
 * backstop), iteration paths on run records, app-node idempotency keys per iteration path,
 * reclaim semantics, best-effort compensation at any depth (loop-body creates undone from their
 * compensation snapshots), the leftovers of a job cancelled mid-loop at any depth, the shared
 * trace budget of nested runs and job/trigger-state retention.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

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

/** Reclaims its own job (simulated runner crash) on its first execution
 *  after being armed, then behaves like a no-op — pins the reclaim
 *  semantics of a crash in the middle of a nested loop. */
class ReclaimOnceNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/test/reclaimOnce", group: "utility", label: "Reclaim once",
    };
    public armed = false;
    public async execute(): Promise<INodeOutcome> {
        if (this.armed) {
            this.armed = false;
            await JobStore.getInstance().reclaimStale(-1);
        }
        return { outputs: {} };
    }
}

/** Probe app node (an installed app's endpoint) — the engine POSTs to it via
 *  axios, which the specs stub to read the idempotency keys. */
const PROBE_APP_NODE = new AppNode({
    appHid: "App.000000000000000000000002", appName: "probe", host: "127.0.0.1", port: 9914,
    endpoint: { path: "/plan" },
});

/** `positions[0].steps[1]` — the readable form of a run's iteration path
 *  (undefined for top-level runs, which carry none). */
function pathOf(run: INodeRun): string | undefined {
    return run.iterationPath ? formatWorkflowIterationPath(run.iterationPath) : undefined;
}

/**
 * End to end: loop containers (ForEach/While subgraphs), best-effort
 * compensation (failed → compensated) and job/trigger-state retention.
 */
describe("Loop containers, compensation and retention e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "loops" });
    let counter = 0;
    const reclaimOnce = new ReclaimOnceNode();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "records",
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
                ref: { ...ConfigurationGenerator.fields.fieldString(), name: "ref", label: "Reference", optional: true },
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
        NodeTypeService.getInstance().register(reclaimOnce);
        NodeTypeService.getInstance().register(PROBE_APP_NODE);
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

    async function createWorkflow(definition: Pick<IWorkflow, "nodes" | "edges"> & { debug?: boolean }): Promise<string> {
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
        // One-shot: TestSetup only clears spies between tests, a persistent
        // implementation would leak into later compensation specs.
        test.spy(ContentResolver.getInstance(), "deleteContent")
            .mockRejectedValueOnce(new Error("undo refused"));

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
        // One-shot per call (see the undo-refused spec): later specs need the real delete.
        const deleteContent = test.spy(ContentResolver.getInstance(), "deleteContent")
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(true);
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

    // ── Nested loops ────────────────────────────────────────────────────

    /** positions × steps: the outer body creates one record per position, the
     *  inner body one per step — reading the outer item via `loops:` and the
     *  outer body's create output via the overlaid `nodes` area. */
    function positionsTimesSteps(extra: { nodes?: IWorkflowNode[]; edges?: IWorkflow["edges"] } = {}): Pick<IWorkflow, "nodes" | "edges"> {
        return {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "positions", nodeType: "workflow/logic/forEach",
                    config: { collect: "{{context(nodes:steps/results)}}" },
                    inputs: { items: "{{context(trigger:data/positions)}}" },
                },
                {
                    id: "mo", nodeType: "workflow/data/create", parent: "positions",
                    config: { bundle: "loops", entity: "records" },
                    inputs: { content: { label: "{{context(loop:item.name)}}" } },
                },
                {
                    id: "steps", nodeType: "workflow/logic/forEach", parent: "positions",
                    config: { collect: "{{context(nodes:step/content/label)}}" },
                    inputs: { items: "{{context(loop:item.steps)}}" },
                },
                {
                    id: "step", nodeType: "workflow/data/create", parent: "steps",
                    config: { bundle: "loops", entity: "records" },
                    inputs: {
                        content: {
                            label: "{{context(loops:positions/item.name)}}-{{context(loop:item)}}-"
                                + "{{context(loops:positions/index)}}.{{context(loop:index)}}",
                            ref: "{{context(nodes:mo/content/_hid)}}",
                        },
                    },
                },
                ...(extra.nodes ?? []),
            ],
            edges: [
                { from: "start", to: "positions" },
                { from: "mo", to: "steps" },
                ...(extra.edges ?? []),
            ],
        };
    }

    it("nested forEach: positions × steps create records, inner nodes read outer iterations, collect works at both levels", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow(positionsTimesSteps());
        const jobId = await runWorkflow(workflowHid, {
            positions: [
                { name: "p0", steps: ["cut", "print"] },
                { name: "p1", steps: ["laminate"] },
            ],
        }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        // The inner collect publishes into the outer iteration scope, where
        // the outer collect gathers it.
        expect(done?.context.nodes.positions).toEqual({
            iterations: 2,
            results: [["p0-cut-0.0", "p0-print-0.1"], ["p1-laminate-1.0"]],
        });
        // No child publication reaches the job context, at any level.
        expect(done?.context.nodes.mo).toBeUndefined();
        expect(done?.context.nodes.steps).toBeUndefined();
        expect(done?.context.nodes.step).toBeUndefined();

        // Run records: the innermost containerId/iteration stay as before,
        // the iteration path names every level outermost first.
        expect(done?.nodeRuns.map(r => [r.nodeId, r.containerId, r.iteration, pathOf(r)])).toEqual([
            ["start", undefined, undefined, undefined],
            ["mo", "positions", 0, "positions[0]"],
            ["step", "steps", 0, "positions[0].steps[0]"],
            ["step", "steps", 1, "positions[0].steps[1]"],
            ["steps", "positions", 0, "positions[0]"],
            ["mo", "positions", 1, "positions[1]"],
            ["step", "steps", 0, "positions[1].steps[0]"],
            ["steps", "positions", 1, "positions[1]"],
            ["positions", undefined, undefined, undefined],
        ]);

        // Every step references the record its own outer iteration created.
        const records = (await ContentResolver.getInstance().findContent({ user, bundle: "loops", entity: "records" })).data;
        const hidOf = (label: string) => String(records.find(r => r.label === label)?._hid);
        const refs = Object.fromEntries(records.filter(r => r.ref).map(r => [String(r.label), String(r.ref)]));
        expect(refs).toEqual({
            "p0-cut-0.0": hidOf("p0"),
            "p0-print-0.1": hidOf("p0"),
            "p1-laminate-1.0": hidOf("p1"),
        });
    });

    it("three levels (forEach > while > forEach): every enclosing loop is addressable via loops:, loop: is the innermost", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "a", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                // Conditions see the own and the enclosing loops' entries.
                {
                    id: "b", nodeType: "workflow/logic/while", parent: "a",
                    config: { conditions: { "loops.b.index": { $lt: 2 }, "loops.a.index": { $gte: 0 } } },
                },
                // The innermost items come from the outermost item.
                { id: "c", nodeType: "workflow/logic/forEach", parent: "b", inputs: { items: "{{context(loops:a/item.letters)}}" } },
                {
                    id: "leaf", nodeType: "workflow/data/create", parent: "c",
                    config: { bundle: "loops", entity: "records" },
                    inputs: {
                        content: {
                            label: "{{context(loops:a/item.tag)}}:{{context(loops:a/index)}}.{{context(loops:b/index)}}."
                                + "{{context(loops:c/index)}}:{{context(loop:item)}}{{context(loop:index)}}",
                        },
                    },
                },
            ],
            edges: [{ from: "start", to: "a" }],
        });

        const jobId = await runWorkflow(workflowHid, {
            items: [{ tag: "x", letters: ["m", "n"] }, { tag: "y", letters: ["o"] }],
        }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        const records = (await ContentResolver.getInstance().findContent({ user, bundle: "loops", entity: "records" })).data;
        expect(records.map(r => String(r.label)).sort()).toEqual([
            "x:0.0.0:m0", "x:0.0.1:n1", "x:0.1.0:m0", "x:0.1.1:n1", "y:1.0.0:o0", "y:1.1.0:o0",
        ]);
        expect(done?.nodeRuns.filter(r => r.nodeId === "leaf").map(pathOf)).toEqual([
            "a[0].b[0].c[0]", "a[0].b[0].c[1]", "a[0].b[1].c[0]", "a[0].b[1].c[1]", "a[1].b[0].c[0]", "a[1].b[1].c[0]",
        ]);
        expect(done?.nodeRuns.filter(r => r.nodeId === "c").map(r => [r.containerId, r.iteration, pathOf(r)])).toEqual([
            ["b", 0, "a[0].b[0]"], ["b", 1, "a[0].b[1]"], ["b", 0, "a[1].b[0]"], ["b", 1, "a[1].b[1]"],
        ]);
    });

    it("fails loudly once the job exceeds 10000 loop body node executions across all levels", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/outer)}}" } },
                {
                    id: "inner", nodeType: "workflow/logic/forEach", parent: "outer",
                    config: { maxIterations: 200 },
                    inputs: { items: "{{context(trigger:data/inner)}}" },
                },
                { id: "tick", nodeType: "workflow/utility/value", parent: "inner", inputs: { v: "{{context(loop:index)}}" } },
                { id: "tock", nodeType: "workflow/utility/value", parent: "inner", inputs: { v: "{{context(loop:index)}}" } },
            ],
            edges: [{ from: "start", to: "outer" }],
        });

        // 50 × (1 inner container + 101 × (tick + tock)) = 10150 executions —
        // every level stays within its own iteration limit, the job does not.
        // Two body nodes per pass keep the job's iterations (50 + 50 × 101 =
        // 5100) below their own cap, so the execution cap is what trips.
        const range = (n: number) => Array.from({ length: n }, (_, i) => i);
        const jobId = await runWorkflow(workflowHid, { outer: range(50), inner: range(101) }, user);
        const failed = await JobStore.getInstance().getById(jobId);

        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("exceeded the limit of 10000 loop body node executions");
        // Exactly the cap ran — the next execution was refused before it started.
        expect(failed?.nodeRuns.filter(r => r.containerId !== undefined)).toHaveLength(10000);
        const innerRuns = failed?.nodeRuns.filter(r => r.nodeId === "inner") ?? [];
        expect(innerRuns.at(-1)?.status).toBe("failed");
        expect(innerRuns.slice(0, -1).every(r => r.status === "done")).toBe(true);
    }, 60_000);

    it("fails loudly once the job exceeds 10000 loop iterations across all levels, even with empty loop bodies", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        // The inner forEach is a pure map (collect only, no body nodes): its
        // passes execute no body node, yet each one still polls cancellation
        // and resolves collect — they must count against a job-wide cap too.
        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                {
                    id: "inner", nodeType: "workflow/logic/forEach", parent: "outer",
                    config: { collect: "{{context(loop:item)}}" },
                    inputs: { items: "{{context(trigger:data/items)}}" },
                },
            ],
            edges: [{ from: "start", to: "outer" }],
        });

        // 100 outer + 100 × 100 inner passes = 10100 iterations, but only the
        // 100 inner container runs are body node executions.
        const range = (n: number) => Array.from({ length: n }, (_, i) => i);
        const jobId = await runWorkflow(workflowHid, { items: range(100) }, user);
        const failed = await JobStore.getInstance().getById(jobId);

        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("exceeded the limit of 10000 loop iterations");
        // 99 full outer passes (9999 iterations) plus the 100th outer pass
        // reach the cap; its first inner pass is refused before it starts.
        const innerRuns = failed?.nodeRuns.filter(r => r.nodeId === "inner") ?? [];
        expect(innerRuns).toHaveLength(100);
        expect(innerRuns.slice(0, -1).every(r => r.status === "done")).toBe(true);
        const refused = innerRuns.at(-1);
        expect([refused?.status, refused && pathOf(refused)]).toEqual(["failed", "outer[99]"]);
    }, 60_000);

    it("polls cancellation between inner iterations: inner and outer container runs end cancelled", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "inner", nodeType: "workflow/logic/forEach", parent: "outer", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "stop", nodeType: "workflow/test/cancelSelf", parent: "inner" },
            ],
            edges: [{ from: "start", to: "outer" }],
        });

        const jobId = await runWorkflow(workflowHid, { items: [1, 2, 3] }, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("cancelled");
        // The first inner pass ran; the abort came before the second.
        expect(job?.nodeRuns.map(r => [r.nodeId, r.status, pathOf(r), r.error])).toEqual([
            ["start", "done", undefined, undefined],
            ["stop", "done", "outer[0].inner[0]", undefined],
            ["inner", "cancelled", "outer[0]", undefined],
            ["outer", "cancelled", undefined, undefined],
        ]);
    });

    it("polls the job deadline between inner iterations", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "inner", nodeType: "workflow/logic/forEach", parent: "outer", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "slow", nodeType: "workflow/test/sleep", parent: "inner", inputs: { ms: 250 } },
            ],
            edges: [{ from: "start", to: "outer" }],
        });

        // The deadline falls inside the first inner pass (see the
        // single-level deadline spec for the manual claim).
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
        expect(failed?.nodeRuns.filter(r => r.nodeId === "slow").map(pathOf)).toEqual(["outer[0].inner[0]"]);
    });

    it("a failure at depth 2 fails every enclosing level and compensates the creates of all levels", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow(positionsTimesSteps({
            nodes: [
                {
                    id: "check", nodeType: "workflow/logic/if", parent: "steps",
                    config: { conditions: { "loops.positions.index": 1, "loop.index": 1 } },
                },
                { id: "boom", nodeType: "workflow/test/fail", parent: "steps" },
            ],
            edges: [
                { from: "step", to: "check" },
                { from: "check", fromBranch: "true", to: "boom" },
            ],
        }));

        const jobId = await runWorkflow(workflowHid, {
            positions: [
                { name: "p0", steps: ["cut", "print"] },
                { name: "p1", steps: ["laminate", "fold", "pack"] },
            ],
        }, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("compensated");
        // The innermost failure names its full iteration path; the enclosing
        // levels pass it through instead of wrapping it once per level.
        expect(job?.error).toBe('Node "positions" failed: Node "boom" failed in iteration positions[1].steps[1]: boom');
        expect(job?.nodeRuns.filter(r => r.status === "failed").map(r => [r.nodeId, pathOf(r)])).toEqual([
            ["boom", "positions[1].steps[1]"],
            ["steps", "positions[1]"],
            ["positions", undefined],
        ]);
        // The third step of p1 never ran.
        expect(job?.nodeRuns.filter(r => r.nodeId === "step").map(pathOf)).toEqual([
            "positions[0].steps[0]", "positions[0].steps[1]", "positions[1].steps[0]", "positions[1].steps[1]",
        ]);
        // Every create of both levels was undone — from its compensation
        // snapshot (the created record's identity only, no debug outputs).
        const creates = job?.nodeRuns.filter(r => r.nodeType === "workflow/data/create") ?? [];
        expect(creates).toHaveLength(6);
        for (const run of creates) {
            expect(Object.keys(run.compensation ?? {})).toEqual(["content"]);
            expect(run.outputs).toBeUndefined();
            expect(run.logs.map(l => l.message)).toContain("compensated");
        }
        // Nothing was left behind: the job does not block a retry.
        expect(job?.compensationIncomplete).toBeUndefined();
        expect(job?.leftovers).toBeUndefined();
        const remaining = await ContentResolver.getInstance().findContent({ user, bundle: "loops", entity: "records" });
        expect(remaining.data).toHaveLength(0);
    });

    it("a cancellation at depth 2 runs no undo: the creates of every level stay as the job's leftovers", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        // The first step of the second position requests the job's
        // cancellation; the inner loop aborts before its next pass.
        const workflowHid = await createWorkflow(positionsTimesSteps({
            nodes: [
                {
                    id: "check", nodeType: "workflow/logic/if", parent: "steps",
                    config: { conditions: { "loops.positions.index": 1, "loop.index": 0 } },
                },
                { id: "stop", nodeType: "workflow/test/cancelSelf", parent: "steps" },
            ],
            edges: [
                { from: "step", to: "check" },
                { from: "check", fromBranch: "true", to: "stop" },
            ],
        }));

        const jobId = await runWorkflow(workflowHid, {
            positions: [
                { name: "p0", steps: ["cut", "print"] },
                { name: "p1", steps: ["laminate", "fold"] },
            ],
        }, user);
        const job = await JobStore.getInstance().getById(jobId);

        expect(job?.status).toBe("cancelled");
        expect(job?.error).toBeFalsy();
        expect(job?.nodeRuns.filter(r => r.status === "cancelled").map(r => [r.nodeId, pathOf(r)])).toEqual([
            ["steps", "positions[1]"],
            ["positions", undefined],
        ]);
        // Nothing was undone: every record of both levels still exists and is
        // named, in execution order, as what the job left behind — which
        // blocks a once-per-record retry until an admin resolves the job.
        const records = (await ContentResolver.getInstance().findContent({ user, bundle: "loops", entity: "records" })).data;
        const hidOf = (label: string) => String(records.find(r => r.label === label)?._hid);
        expect(records).toHaveLength(5);
        expect(job?.compensationIncomplete).toBe(true);
        expect(job?.leftovers).toEqual({
            cause: "cancelled",
            effects: [
                { nodeId: "mo", target: hidOf("p0") },
                { nodeId: "step", target: hidOf("p0-cut-0.0") },
                { nodeId: "step", target: hidOf("p0-print-0.1") },
                { nodeId: "mo", target: hidOf("p1") },
                { nodeId: "step", target: hidOf("p1-laminate-1.0") },
            ],
        });
        for (const run of job?.nodeRuns.filter(r => r.nodeType === "workflow/data/create") ?? []) {
            expect(run.logs.map(l => l.message)).not.toContain("compensated");
        }
    });

    it("nested runs share the job's one trace budget: deep snapshots past it name the used-up budget", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            debug: true,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "inner", nodeType: "workflow/logic/forEach", parent: "outer", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "copy", nodeType: "workflow/utility/value", parent: "inner", inputs: { blob: "{{context(trigger:data/blob)}}" } },
            ],
            edges: [{ from: "start", to: "outer" }],
        });

        // 6 × 6 copies, each with a 60 KB input and output snapshot: about
        // 4.3 MB of trace, past the 4 MB budget of the job.
        const blob = "x".repeat(60 * 1024);
        const jobId = await runWorkflow(workflowHid, { items: [0, 1, 2, 3, 4, 5], blob }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        const copies = done?.nodeRuns.filter(r => r.nodeId === "copy") ?? [];
        expect(copies).toHaveLength(36);
        expect(copies[0].outputs).toEqual({ blob });
        const last = copies.at(-1)!;
        expect(pathOf(last)).toBe("outer[5].inner[5]");
        expect(last.outputs?.[OMITTED_KEY]).toMatch(/trace snapshot budget of this job \(4\.0 MB\) is used up/);
        // All levels together stay within the one budget (plus the markers).
        expect(TraceSnapshotBudget.forRuns(done?.nodeRuns ?? []).spent).toBeLessThan(TRACE_JOB_BUDGET_BYTES + 4 * 1024);
    });

    it("gives app nodes an idempotency key per iteration path (unchanged outside loops)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post").mockResolvedValue({ status: 200, data: { outputs: { ok: true } } });

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "top", nodeType: PROBE_APP_NODE.meta.id },
                { id: "positions", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "outerApp", nodeType: PROBE_APP_NODE.meta.id, parent: "positions" },
                { id: "steps", nodeType: "workflow/logic/forEach", parent: "positions", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "innerApp", nodeType: PROBE_APP_NODE.meta.id, parent: "steps" },
            ],
            edges: [
                { from: "start", to: "top" },
                { from: "top", to: "positions" },
                { from: "outerApp", to: "steps" },
            ],
        });

        const jobId = await runWorkflow(workflowHid, { items: ["a", "b"] }, user);
        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("done");

        const requests = axiosPost.mock.calls.map(call => call[1] as IAppNodeRequest);
        expect(requests.map(r => r.idempotencyKey)).toEqual([
            `${jobId}:top`,
            `${jobId}:outerApp:positions[0]`,
            `${jobId}:innerApp:positions[0]:steps[0]`,
            `${jobId}:innerApp:positions[0]:steps[1]`,
            `${jobId}:outerApp:positions[1]`,
            `${jobId}:innerApp:positions[1]:steps[0]`,
            `${jobId}:innerApp:positions[1]:steps[1]`,
        ]);
        // The node id on the wire stays the plain node id.
        expect(requests.map(r => r.nodeId)).toEqual(["top", "outerApp", "innerApp", "innerApp", "outerApp", "innerApp", "innerApp"]);
    });

    it("a crash mid inner loop re-runs the outermost container from scratch, with the same idempotency keys", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const axiosPost = test.spy(Axios, "post").mockResolvedValue({ status: 200, data: { outputs: { ok: true } } });

        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "before", nodeType: "workflow/utility/value", inputs: { v: 1 } },
                { id: "positions", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "steps", nodeType: "workflow/logic/forEach", parent: "positions", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "plan", nodeType: PROBE_APP_NODE.meta.id, parent: "steps" },
                { id: "crash", nodeType: "workflow/test/reclaimOnce", parent: "steps" },
            ],
            edges: [
                { from: "start", to: "before" },
                { from: "before", to: "positions" },
                { from: "plan", to: "crash" },
            ],
        });

        // The first execution loses its claim inside positions[0].steps[0]:
        // it runs on (it cannot notice), but its container progress is never
        // persisted — the next claim resumes AFTER "before" and re-runs the
        // whole outermost container.
        reclaimOnce.armed = true;
        const jobId = await runWorkflow(workflowHid, { items: ["a", "b"] }, user);
        const done = await JobStore.getInstance().getById(jobId);

        expect(done?.status).toBe("done");
        const keys = axiosPost.mock.calls.map(call => (call[1] as IAppNodeRequest).idempotencyKey);
        const firstPass = [
            `${jobId}:plan:positions[0]:steps[0]`, `${jobId}:plan:positions[0]:steps[1]`,
            `${jobId}:plan:positions[1]:steps[0]`, `${jobId}:plan:positions[1]:steps[1]`,
        ];
        expect(keys).toEqual([...firstPass, ...firstPass]);
        // Top-level progress before the container ran once; the trace holds
        // only the re-run's child runs.
        expect(done?.nodeRuns.filter(r => r.nodeId === "before").map(r => r.attempt)).toEqual([1]);
        expect(done?.nodeRuns.filter(r => r.nodeId === "positions").map(r => r.attempt)).toEqual([1]);
        expect(done?.nodeRuns.filter(r => r.containerId !== undefined)).toHaveLength(10);
    });

    it("refuses a fourth nesting level at runtime too (hand-edited yml that skipped the save gate)", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflowHid = await createWorkflow({
            nodes: [{ id: "start", nodeType: "workflow/trigger/manual" }],
            edges: [],
        });
        const snapshot = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!.cloneValues();
        const loop = (id: string, parent?: string): IWorkflowNode => ({
            id, nodeType: "workflow/logic/forEach", ...(parent ? { parent } : {}),
            inputs: { items: "{{context(trigger:data/items)}}" },
        });
        snapshot.nodes = [
            { id: "start", nodeType: "workflow/trigger/manual" },
            loop("l1"), loop("l2", "l1"), loop("l3", "l2"), loop("l4", "l3"),
            { id: "leaf", nodeType: "workflow/utility/value", parent: "l4", inputs: { v: 1 } },
        ];
        snapshot.edges = [{ from: "start", to: "l1" }];
        const now = new Date();
        await JobStore.getInstance().create({
            workflow: snapshot,
            context: { trigger: { data: { items: [1] } }, nodes: {}, vars: {}, workflow: {} },
            triggerNodeRun: {
                nodeId: "start", nodeType: "workflow/trigger/manual", attempt: 1,
                status: "done", branch: "default", startedAt: now, endedAt: now, logs: [],
            },
            triggeredByHid: user._hid.toString(),
        });
        await RunnerHost.getInstance().drainOnce();

        const [failed] = await JobStore.getInstance().list({ workflowHid });
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("loop containers can be nested at most 3 levels");
        expect(failed?.nodeRuns.some(r => r.nodeId === "leaf")).toBe(false);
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
