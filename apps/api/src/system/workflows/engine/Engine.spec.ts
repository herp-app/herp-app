import type { IUser, IWorkflowEdge, IWorkflowNode } from "herp-types";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { IWorkflow } from "../Workflow.js";
import TestSetup from "../../../../test/TestSetup.js";
import WorkflowSchema from "../WorkflowSchema.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import Engine from "./Engine.js";
import UserService from "../../user/UserService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import { WorkflowNodeType } from "./NodeType.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "./NodeType.js";

/** @file Unit tests of the workflow Engine: headless graph execution with branches, conditions, timeouts, suspend and resume, and cancellation. */

const USER_HID = "Content__system__users.60225da27a5b7d4bff0bf776";
const BUNDLE_HID = "Bundle.60225c7f7b6d3248e45a5f00";

describe("Engine (headless graph execution)", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();

        const user = test.createUser({
            _hid: USER_HID, type: "content", bundle: "system", entity: "users",
            email: "engine@test.local", roles: [],
        } as unknown as IUser);
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
        const user = test.createUser({
            _hid: USER_HID, type: "content", bundle: "system", entity: "users",
            email: "engine@test.local", roles: [],
        } as unknown as IUser);
        test.mocks.UserService.getUserById.mockResolvedValue(user);
    });
    afterEach(async () => { await test.afterEach(); });

    /** Build a workflow snapshot through the schema (like the config service
     *  does) and create a claimed job for it, seeded with a manual-trigger
     *  occurrence — the same shape the trigger app produces. */
    async function createClaimedJob(args: {
        nodes: IWorkflowNode[];
        edges: IWorkflowEdge[];
        triggerData?: Record<string, unknown>;
        debug?: boolean;
        timeout?: number;
    }): Promise<IWorkflowJobRecord> {
        const workflow = new WorkflowSchema().build({
            _hid: undefined,
            type: "workflow",
            bundle: BUNDLE_HID,
            name: "spec",
            label: "Spec",
            debug: args.debug,
            timeout: args.timeout,
            nodes: args.nodes,
            edges: args.edges,
        } as unknown as IWorkflow);

        const occurrence = { data: args.triggerData ?? {}, actor: USER_HID };
        const context: IJobContext = {
            trigger: occurrence,
            nodes: { trigger: occurrence },
            vars: {},
            workflow: { name: "spec", hid: String(workflow._hid) },
        };
        const triggerNodeRun: INodeRun = {
            nodeId: "trigger", nodeType: "workflow/trigger/manual", attempt: 1,
            status: "done", branch: "default", startedAt: new Date(), endedAt: new Date(), logs: [],
        };
        await JobStore.getInstance().create({
            workflow: workflow.cloneValues(),
            context, triggerNodeRun,
            triggeredByHid: USER_HID,
        });
        const claimed = await JobStore.getInstance().claimNext("spec-runner");
        if (!claimed) { throw new Error("claim failed"); }
        return claimed;
    }

    const trigger: IWorkflowNode = { id: "trigger", nodeType: "workflow/trigger/manual" };

    it("runs a linear flow and resolves expressions against the layered context", async () => {
        const job = await createClaimedJob({
            triggerData: { name: "World" },
            nodes: [
                trigger,
                { id: "value1", nodeType: "workflow/utility/value", inputs: { greeting: "Hello {{context(trigger:data/name)}}" } },
                { id: "vars1", nodeType: "workflow/utility/variables", inputs: { upper: "{{context(nodes:value1/greeting)}}!" } },
                { id: "debug1", nodeType: "workflow/utility/debug", inputs: { out: "{{context(vars:upper)}}" } },
            ],
            edges: [
                { from: "trigger", to: "value1" },
                { from: "value1", to: "vars1" },
                { from: "vars1", to: "debug1" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");

        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.value1).toEqual({ greeting: "Hello World" });
        expect(done?.context.vars.upper).toBe("Hello World!");
        expect(done?.context.nodes.debug1).toEqual({ out: "Hello World!" });
        expect(done?.nodeRuns.map(r => r.nodeId)).toEqual(["trigger", "value1", "vars1", "debug1"]);
    });

    it("never schedules decorative comment nodes — the job completes without a run for them", async () => {
        const job = await createClaimedJob({
            nodes: [
                trigger,
                { id: "value1", nodeType: "workflow/utility/value", inputs: { out: "x" } },
                // Free-floating annotation — no edges; an unfiltered comment
                // would count as ready and execute.
                { id: "note1", nodeType: "workflow/utility/comment", label: "Docs" },
            ],
            edges: [{ from: "trigger", to: "value1" }],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");

        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.some(r => r.nodeId === "note1")).toBe(false);
        expect(done?.context.nodes.note1).toBeUndefined();
    });

    it("takes the matching if-branch and joins the diamond afterwards", async () => {
        // Context-first conditions: field keys are context paths evaluated
        // against the job context root — no inputs involved.
        const diamond = (value: number) => createClaimedJob({
            triggerData: { value },
            nodes: [
                trigger,
                {
                    id: "if1", nodeType: "workflow/logic/if",
                    config: { conditions: { "trigger.data.value": { $gte: 10 } } },
                },
                { id: "big", nodeType: "workflow/utility/value", inputs: { path: "big" } },
                { id: "small", nodeType: "workflow/utility/value", inputs: { path: "small" } },
                { id: "merge", nodeType: "workflow/utility/debug", inputs: { done: true } },
            ],
            edges: [
                { from: "trigger", to: "if1" },
                { from: "if1", fromBranch: "true", to: "big" },
                { from: "if1", fromBranch: "false", to: "small" },
                { from: "big", to: "merge" },
                { from: "small", to: "merge" },
            ],
        });

        const jobBig = await diamond(42);
        await Engine.getInstance().executeJob(jobBig, "spec-runner");
        const doneBig = await JobStore.getInstance().getById(jobBig._id);
        expect(doneBig?.status).toBe("done");
        const ranBig = doneBig!.nodeRuns.map(r => r.nodeId);
        expect(ranBig).toContain("big");
        expect(ranBig).not.toContain("small");
        // The join after the diamond runs although the false branch is dead.
        expect(ranBig).toContain("merge");

        const jobSmall = await diamond(3);
        await Engine.getInstance().executeJob(jobSmall, "spec-runner");
        const doneSmall = await JobStore.getInstance().getById(jobSmall._id);
        const ranSmall = doneSmall!.nodeRuns.map(r => r.nodeId);
        expect(ranSmall).toContain("small");
        expect(ranSmall).not.toContain("big");
        expect(ranSmall).toContain("merge");
    });

    it("records the inspected condition values as the if run's inputs — debug flag independent", async () => {
        const job = await createClaimedJob({
            triggerData: { value: 42 },
            nodes: [
                trigger,
                {
                    id: "if1", nodeType: "workflow/logic/if",
                    // currentUser paths observe the execution identity.
                    config: { conditions: { "trigger.data.value": { $gte: 10 }, "currentUser.email": "engine@test.local" } },
                },
                { id: "after", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "trigger", to: "if1" },
                { from: "if1", fromBranch: "true", to: "after" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.map(r => r.nodeId)).toContain("after");
        // The job runs WITHOUT the debug flag — trace inputs land anyway.
        expect(done?.debug).toBeFalsy();
        const ifRun = done?.nodeRuns.find(r => r.nodeId === "if1");
        expect(ifRun?.inputs).toEqual({
            "trigger.data.value": 42,
            "currentUser.email": "engine@test.local",
        });
    });

    it("evaluates computed {{…}} condition keys against the job context", async () => {
        const job = await createClaimedJob({
            triggerData: { value: 42 },
            nodes: [
                trigger,
                {
                    id: "if1", nodeType: "workflow/logic/if",
                    // The KEY itself is an expression — resolved like node
                    // input expressions, then compared by the operator.
                    config: { conditions: { "{{context(trigger:data/value)}}": { $eq: 42 } } },
                },
                { id: "yes", nodeType: "workflow/utility/value", inputs: { hit: true } },
            ],
            edges: [
                { from: "trigger", to: "if1" },
                { from: "if1", fromBranch: "true", to: "yes" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.map(r => r.nodeId)).toContain("yes");
        // The inspected map records the ORIGINAL expression key with its
        // resolved value.
        expect(done?.nodeRuns.find(r => r.nodeId === "if1")?.inputs).toEqual({
            "{{context(trigger:data/value)}}": 42,
        });
    });

    it("fails the node on unreadable conditions instead of degrading to match-all", async () => {
        // A broken JSON string can only come from a hand-edited yml — the
        // config write gate rejects it, but the engine must still fail loudly
        // instead of silently taking the true branch.
        const job = await createClaimedJob({
            triggerData: { value: 1 },
            nodes: [
                trigger,
                {
                    id: "if1", nodeType: "workflow/logic/if",
                    config: { conditions: "{not json" },
                },
                { id: "after", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "trigger", to: "if1" },
                { from: "if1", fromBranch: "true", to: "after" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("failed");
        expect(done?.error).toContain("invalid conditions");
        expect(done?.nodeRuns.map(r => r.nodeId)).not.toContain("after");
    });

    it("routes through the first matching switch case", async () => {
        const job = await createClaimedJob({
            triggerData: { kind: "order" },
            nodes: [
                trigger,
                {
                    id: "switch1", nodeType: "workflow/logic/switch",
                    config: {
                        cases: [
                            { branch: "inquiry", conditions: { "trigger.data.kind": "inquiry" } },
                            { branch: "order", conditions: { "trigger.data.kind": "order" } },
                        ],
                    },
                },
                { id: "handleOrder", nodeType: "workflow/utility/value", inputs: { handled: "order" } },
                { id: "handleOther", nodeType: "workflow/utility/value", inputs: { handled: "other" } },
            ],
            edges: [
                { from: "trigger", to: "switch1" },
                { from: "switch1", fromBranch: "order", to: "handleOrder" },
                { from: "switch1", fromBranch: "default", to: "handleOther" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        const ran = done!.nodeRuns.map(r => r.nodeId);
        expect(ran).toContain("handleOrder");
        expect(ran).not.toContain("handleOther");
        // Trace inputs: the union of what all EVALUATED cases looked at.
        expect(done!.nodeRuns.find(r => r.nodeId === "switch1")?.inputs).toEqual({
            "trigger.data.kind": "order",
        });
    });

    it("fails the job when a node type is unknown", async () => {
        const job = await createClaimedJob({
            nodes: [trigger, { id: "ghost", nodeType: "workflow/utility/doesNotExist" }],
            edges: [{ from: "trigger", to: "ghost" }],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("failed");
        expect(done?.error).toContain("ghost");
        expect(done?.nodeRuns.find(r => r.nodeId === "ghost")?.status).toBe("failed");
    });

    it("records data snapshots in nodeRuns only with the debug flag", async () => {
        const nodes: IWorkflowNode[] = [
            trigger,
            { id: "value1", nodeType: "workflow/utility/value", inputs: { a: 1 } },
        ];
        const edges: IWorkflowEdge[] = [{ from: "trigger", to: "value1" }];

        const plain = await createClaimedJob({ nodes, edges });
        await Engine.getInstance().executeJob(plain, "spec-runner");
        const plainRun = (await JobStore.getInstance().getById(plain._id))!.nodeRuns.find(r => r.nodeId === "value1");
        expect(plainRun?.inputs).toBeUndefined();
        expect(plainRun?.outputs).toBeUndefined();

        const debug = await createClaimedJob({ nodes, edges, debug: true });
        await Engine.getInstance().executeJob(debug, "spec-runner");
        const debugRun = (await JobStore.getInstance().getById(debug._id))!.nodeRuns.find(r => r.nodeId === "value1");
        expect(debugRun?.inputs).toEqual({ a: 1 });
        expect(debugRun?.outputs).toEqual({ a: 1 });
    });

    it("joins a node fed by several triggers when only one trigger fired", async () => {
        const job = await createClaimedJob({
            triggerData: {},
            nodes: [
                trigger,
                { id: "contentTrigger", nodeType: "workflow/trigger/contentEvent", config: { entity: "orders" } },
                { id: "join", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "trigger", to: "join" },
                { from: "contentTrigger", to: "join" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.map(r => r.nodeId)).toContain("join");
    });

    it("fails loudly on cycles instead of reporting a silent done", async () => {
        const job = await createClaimedJob({
            nodes: [
                trigger,
                { id: "a", nodeType: "workflow/utility/value", inputs: {} },
                { id: "b", nodeType: "workflow/utility/value", inputs: {} },
            ],
            edges: [
                { from: "trigger", to: "a" },
                { from: "a", to: "b" },
                { from: "b", to: "a" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("failed");
        expect(done?.error).toMatch(/cycle|never become ready/i);
    });

    it("enforces the job timeout", async () => {
        const job = await createClaimedJob({
            timeout: 1,
            nodes: [trigger, { id: "value1", nodeType: "workflow/utility/value", inputs: { a: 1 } }],
            edges: [{ from: "trigger", to: "value1" }],
        });

        // Simulate an expired window without waiting: the engine reads the
        // deadline from the passed record.
        await Engine.getInstance().executeJob({ ...job, startedAt: new Date(Date.now() - 5_000) }, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("failed");
        expect(done?.error).toMatch(/timed out/);
    });

    it("suspends on a suspending node and resumes without re-running done nodes", async () => {
        class SuspendOnceNode extends WorkflowNodeType {
            public static executions = 0;
            public readonly meta: INodeTypeMeta = {
                id: "workflow/test/suspendOnce", group: "utility", label: "Suspend once",
            };
            public async execute(_args: INodeExecuteArgs): Promise<INodeOutcome> {
                SuspendOnceNode.executions++;
                if (SuspendOnceNode.executions === 1) {
                    return { suspend: { reason: "userTask" } };
                }
                return { outputs: { resumed: true } };
            }
        }
        NodeTypeService.getInstance().register(new SuspendOnceNode());

        const job = await createClaimedJob({
            nodes: [
                trigger,
                { id: "value1", nodeType: "workflow/utility/value", inputs: { a: 1 } },
                { id: "wait1", nodeType: "workflow/test/suspendOnce" },
                { id: "after", nodeType: "workflow/utility/debug", inputs: { done: true } },
            ],
            edges: [
                { from: "trigger", to: "value1" },
                { from: "value1", to: "wait1" },
                { from: "wait1", to: "after" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        let stored = await JobStore.getInstance().getById(job._id);
        expect(stored?.status).toBe("suspended");
        expect(stored?.waitState).toMatchObject({ nodeId: "wait1", reason: "userTask" });
        expect(stored?.nodeRuns.filter(r => r.nodeId === "value1")).toHaveLength(1);

        // Wake up (in production a user task or the resume endpoint does
        // this), re-claim and execute again.
        await JobStore.getInstance().wake(job._id);
        const reclaimed = await JobStore.getInstance().claimNext("spec-runner");
        expect(reclaimed?._id).toBe(job._id);

        await Engine.getInstance().executeJob(reclaimed!, "spec-runner");
        stored = await JobStore.getInstance().getById(job._id);
        expect(stored?.status).toBe("done");
        // value1 ran exactly once across both executions; wait1 re-executed
        // after the wake-up and published on its final run.
        expect(stored?.nodeRuns.filter(r => r.nodeId === "value1")).toHaveLength(1);
        expect(SuspendOnceNode.executions).toBe(2);
        expect(stored?.context.nodes.wait1).toEqual({ resumed: true });
        expect(stored?.nodeRuns.map(r => r.nodeId)).toContain("after");
    });

    it("delivers the resume payload to the woken node exactly once", async () => {
        class WaitForAnswerNode extends WorkflowNodeType {
            public readonly meta: INodeTypeMeta = {
                id: "workflow/test/waitForAnswer", group: "utility", label: "Wait for answer",
            };
            public async execute({ resuming, resumePayload }: INodeExecuteArgs): Promise<INodeOutcome> {
                if (!resuming) {
                    return { suspend: { reason: "userTask", token: "tok-1" } };
                }
                return { outputs: { received: resumePayload ?? null } };
            }
        }
        NodeTypeService.getInstance().register(new WaitForAnswerNode());

        const job = await createClaimedJob({
            nodes: [
                trigger,
                { id: "wait1", nodeType: "workflow/test/waitForAnswer" },
            ],
            edges: [{ from: "trigger", to: "wait1" }],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        expect((await JobStore.getInstance().getById(job._id))?.waitState?.token).toBe("tok-1");

        expect(await JobStore.getInstance().resume(job._id, { token: "tok-1", payload: { approved: true } })).toBe(true);
        const reclaimed = await JobStore.getInstance().claimNext("spec-runner");
        await Engine.getInstance().executeJob(reclaimed!, "spec-runner");

        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.wait1).toEqual({ received: { approved: true } });
        expect(done?.resume).toBeUndefined();
    });

    it("delay node parks the job and completes after the wake-up", async () => {
        const job = await createClaimedJob({
            nodes: [
                trigger,
                { id: "delay1", nodeType: "workflow/utility/delay", inputs: { seconds: 0 } },
                { id: "after", nodeType: "workflow/utility/value", inputs: { done: true } },
            ],
            edges: [
                { from: "trigger", to: "delay1" },
                { from: "delay1", to: "after" },
            ],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const parked = await JobStore.getInstance().getById(job._id);
        expect(parked?.status).toBe("suspended");
        expect(parked?.waitState?.reason).toBe("delay");

        // seconds=0: immediately due.
        expect(await JobStore.getInstance().wakeDueDelays()).toBe(1);
        const reclaimed = await JobStore.getInstance().claimNext("spec-runner");
        await Engine.getInstance().executeJob(reclaimed!, "spec-runner");

        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.filter(r => r.nodeId === "delay1").map(r => r.status)).toEqual(["suspended", "done"]);
        expect(done?.nodeRuns.map(r => r.nodeId)).toContain("after");
        expect(done?.nodeRuns.find(r => r.nodeId === "delay1" && r.status === "done")?.attempt).toBe(2);
    });

    it("fetch node loads content through the resolver with the job user", async () => {
        const fetched = { _hid: "Content__trg__orders.1", amount: 5 };
        test.spy(ContentResolver.getInstance(), "getContentById").mockResolvedValue(fetched);

        const job = await createClaimedJob({
            triggerData: { id: "Content__trg__orders.1" },
            nodes: [
                trigger,
                {
                    id: "fetch1", nodeType: "workflow/data/fetch",
                    config: { bundle: "trg", entity: "orders" },
                    inputs: { id: "{{context(trigger:data/id)}}" },
                },
            ],
            edges: [{ from: "trigger", to: "fetch1" }],
        });

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.fetch1).toEqual({ content: fetched });
        const call = test.mocks.ContentResolver.getContentById.mock.calls[0][0] as { user: { _hid: unknown }; id: string };
        expect(String(call.user._hid)).toBe(USER_HID);
        expect(call.id).toBe("Content__trg__orders.1");
    });

    it("cancels between nodes when cancellation is requested", async () => {
        const job = await createClaimedJob({
            nodes: [trigger, { id: "value1", nodeType: "workflow/utility/value", inputs: { a: 1 } }],
            edges: [{ from: "trigger", to: "value1" }],
        });
        await JobStore.getInstance().requestCancel(job._id);

        await Engine.getInstance().executeJob(job, "spec-runner");
        const done = await JobStore.getInstance().getById(job._id);
        expect(done?.status).toBe("cancelled");
        expect(done?.nodeRuns.map(r => r.nodeId)).toEqual(["trigger"]);
    });
});
