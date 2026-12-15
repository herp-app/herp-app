import type { IWorkflow } from "../Workflow.js";
import type { IWorkflowJobRecord } from "./types.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import type User from "../../user/User.js";

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * @file A workflow starts other workflows (e2e): the node "Start other workflows" names a signal,
 * and every active workflow with the trigger "Started by another workflow" on that signal gets a
 * run of its own. Covered: several listeners in their order, the data, actor, tenant, source and
 * caller a started run sees, disabled workflows and other signals, the identity of a started run
 * (its own runAs, else the caller's user), one start per pass of a loop, a workflow that runs the
 * same steps from a button and from a signal with one run per record at a time, the two guards of
 * a chain (at most five levels, no workflow twice) and the save-time checks of the signal.
 */
describe("Start other workflows e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    const START = "workflow/logic/startWorkflows";
    const STARTED = "workflow/trigger/startedByWorkflow";

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
    }

    /** Every user the engine asks for is one of these. */
    function knownUsers(...users: User[]): void {
        test.spy(UserService.getInstance(), "getUserById").mockImplementation(async (hid: unknown) => {
            const found = users.find((user) => user._hid.toString() === String(hid));
            if (!found) { throw new Error(`unknown user ${String(hid)}`); }
            return found;
        });
    }

    async function createWorkflow(name: string, definition: Partial<IWorkflow>): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `${name}${counter++}`,
            label: name,
            ...definition,
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** A workflow a manual start runs, which then sends `signal` with the manual start's data. */
    function sender(name: string, signal: string, extra: Partial<IWorkflow> = {}): Promise<string> {
        return createWorkflow(name, {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "send", nodeType: START, config: { signal }, inputs: { data: { value: "{{context(trigger:data/value;defaultValue:)}}" } } },
            ],
            edges: [{ from: "start", to: "send" }],
            ...extra,
        } as unknown as Partial<IWorkflow>);
    }

    /** A workflow that listens to `signal` and notes what it was started with. */
    function listener(name: string, signal: string, options: { order?: number } & Partial<IWorkflow> = {}): Promise<string> {
        const { order, ...extra } = options;
        return createWorkflow(name, {
            nodes: [
                { id: "start", nodeType: STARTED, config: { signal, ...(order === undefined ? {} : { order }) } },
                { id: "note", nodeType: "workflow/utility/variables", inputs: { got: "{{context(trigger:data/value;defaultValue:)}}" } },
            ],
            edges: [{ from: "start", to: "note" }],
            ...extra,
        } as unknown as Partial<IWorkflow>);
    }

    /** Starts a workflow by hand and runs everything that follows. Answers the run of the workflow. */
    async function run(workflowHid: string, user: User, data: Record<string, unknown> = {}, tenant?: string): Promise<IWorkflowJobRecord> {
        const result = await WorkflowResolver.getInstance().triggerWorkflow(workflowHid, data, user, tenant);
        await RunnerHost.getInstance().drainOnce();
        const job = await JobStore.getInstance().getById(result.jobId as string);
        if (!job) { throw new Error("the run is gone"); }
        return job;
    }

    const runsOf = (workflowHid: string): Promise<IWorkflowJobRecord[]> => JobStore.getInstance().list({ workflowHid });

    it("starts every workflow that listens to the signal, in the order of their triggers and then by name", async () => {
        const user = privilegedUser();
        knownUsers(user);
        const late = await listener("alpha", "order created", { order: 20 });
        const unordered = await listener("beta", "order created");
        const early = await listener("gamma", "order created", { order: 10 });
        const other = await listener("delta", "something else");
        const caller = await sender("caller", "order created");

        const job = await run(caller, user, { value: "A-1" });
        expect(job.status).toBe("done");
        const started = job.context.nodes.send.started as Array<{ workflow: string; job: string }>;
        // Numbered triggers first by their number, then the ones without a number by name.
        expect(started.map((entry) => entry.workflow)).toEqual([early, late, unordered]);
        expect(job.context.nodes.send.count).toBe(3);
        expect(await runsOf(other)).toHaveLength(0);

        for (const entry of started) {
            const startedJob = await JobStore.getInstance().getById(entry.job);
            expect(startedJob?.status).toBe("done");
            expect(startedJob?.workflowHid).toBe(entry.workflow);
            expect(startedJob?.context.vars.got).toBe("A-1");
        }
    });

    it("hands a started run the data, the caller's user and tenant, the source and who started it", async () => {
        const user = privilegedUser();
        knownUsers(user);
        const target = await listener("target", "tell");
        const caller = await sender("caller", "tell");

        const job = await run(caller, user, { value: 42 }, "Tenant.6b17f0a1c0ffee0000000001");
        const [started] = await runsOf(target);
        expect(started.context.trigger).toMatchObject({
            data: { value: 42 },
            actor: user._hid.toString(),
            tenant: "Tenant.6b17f0a1c0ffee0000000001",
            source: "workflow",
            caller: { workflow: caller, job: job._id, chain: [caller] },
        });
        expect(started.triggeredByHid).toBe(user._hid.toString());
    });

    it("starts no disabled workflow, and succeeds when nobody listens", async () => {
        const user = privilegedUser();
        knownUsers(user);
        const off = await listener("off", "quiet", { disabled: true });
        const caller = await sender("caller", "quiet");

        const job = await run(caller, user);
        expect(job.status).toBe("done");
        expect(job.context.nodes.send).toMatchObject({ started: [], count: 0 });
        expect(await runsOf(off)).toHaveLength(0);
    });

    it("runs a started workflow as its own runAs, else as the user of the caller", async () => {
        const user = privilegedUser();
        const robot = privilegedUser();
        knownUsers(user, robot);
        const own = await listener("own", "identity", { runAs: robot._hid.toString() });
        const inherited = await listener("inherited", "identity");
        const caller = await sender("caller", "identity");

        await run(caller, user);
        const [ownRun] = await runsOf(own);
        const [inheritedRun] = await runsOf(inherited);
        expect(ownRun.runAsHid).toBe(robot._hid.toString());
        expect(ownRun.triggeredByHid).toBe(user._hid.toString());
        // No runAs of its own: the run acts as the user who caused it.
        expect(inheritedRun.runAsHid ?? null).toBeNull();
        expect(inheritedRun.triggeredByHid).toBe(user._hid.toString());
        expect(ownRun.status).toBe("done");
        expect(inheritedRun.status).toBe("done");
    });

    it("starts one run per pass of a loop, each with its own data", async () => {
        const user = privilegedUser();
        knownUsers(user);
        const target = await listener("target", "each item");
        const caller = await createWorkflow("looping", {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "send", nodeType: START, parent: "loop", config: { signal: "each item" }, inputs: { data: { value: "{{context(loop:item)}}" } } },
            ],
            edges: [{ from: "start", to: "loop" }],
        } as unknown as Partial<IWorkflow>);

        const job = await run(caller, user, { items: ["a", "b", "c"] });
        expect(job.status).toBe("done");
        const runs = await runsOf(target);
        expect(runs.map((started) => started.context.vars.got).sort()).toEqual(["a", "b", "c"]);
        expect(runs.every((started) => started.status === "done")).toBe(true);
    });

    it("runs the same steps from a button and from a signal, one run per record at a time, also out of nested loops", async () => {
        const user = privilegedUser();
        knownUsers(user);
        // The target names its record in the place of each trigger, then both go the same way.
        const target = await createWorkflow("perrecord", {
            concurrency: { policy: "queue", key: "{{context(trigger:/contentId;defaultValue:)}}{{context(trigger:/data/article;defaultValue:)}}" },
            nodes: [
                { id: "button", nodeType: "workflow/trigger/menu", config: { key: "go" } },
                { id: "signal", nodeType: STARTED, config: { signal: "one record" } },
                { id: "fromMenu", nodeType: "workflow/utility/variables", inputs: { article: "{{context(trigger:/contentId;)}}" } },
                { id: "fromSignal", nodeType: "workflow/utility/variables", inputs: { article: "{{context(trigger:/data/article;)}}" } },
                { id: "work", nodeType: "workflow/utility/value", inputs: { value: "{{context(vars:/article;)}}" } },
            ],
            edges: [
                { from: "button", to: "fromMenu" }, { from: "fromMenu", to: "work" },
                { from: "signal", to: "fromSignal" }, { from: "fromSignal", to: "work" },
            ],
        } as unknown as Partial<IWorkflow>);
        // The caller walks pages of records and sends one signal per record.
        const caller = await createWorkflow("pages", {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "eachPage", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:/data/pages;)}}" } },
                { id: "eachRecord", nodeType: "workflow/logic/forEach", parent: "eachPage", inputs: { items: "{{context(loop:/item;)}}" } },
                { id: "send", nodeType: START, parent: "eachRecord", config: { signal: "one record" }, inputs: { data: { article: "{{context(loop:/item;)}}" } } },
            ],
            edges: [{ from: "start", to: "eachPage" }],
        } as unknown as Partial<IWorkflow>);
        const records = ["Content__sales__orders.62fdfc4ef03c9f6631ad5b81", "Content__sales__orders.62fdfc4ef03c9f6631ad5b82", "Content__sales__orders.62fdfc4ef03c9f6631ad5b83"];

        const job = await run(caller, user, { pages: [[records[0], records[1]], [records[2]]] });
        expect(job.status).toBe("done");
        const bySignal = await runsOf(target);
        expect(bySignal.map((started) => started.status)).toEqual(["done", "done", "done"]);
        expect(bySignal.map((started) => started.context.nodes.work.value).sort()).toEqual(records);
        expect(bySignal.map((started) => started.concurrencyKey).sort()).toEqual(records);
        expect(bySignal.every((started) => started.context.nodes.fromMenu === undefined)).toBe(true);

        // The button of a record runs the same steps and shares the record's key.
        const pressed = await WorkflowResolver.getInstance().triggerWorkflow(target, undefined, user, undefined, "go", { source: "menu", contentId: records[0] });
        await RunnerHost.getInstance().drainOnce();
        const byButton = await JobStore.getInstance().getById(pressed.jobId as string);
        expect(byButton?.status).toBe("done");
        expect(byButton?.context.nodes.work.value).toBe(records[0]);
        expect(byButton?.concurrencyKey).toBe(records[0]);
        expect(byButton?.context.nodes.fromSignal).toBeUndefined();
    });

    it("lets a chain go five levels deep and refuses the sixth", async () => {
        const user = privilegedUser();
        knownUsers(user);
        // Six workflows in a row: each listens to its own signal and sends the next one.
        const link = (index: number): Promise<string> => createWorkflow(`link${index}`, {
            nodes: [
                index === 1 ? { id: "start", nodeType: "workflow/trigger/manual" } : { id: "start", nodeType: STARTED, config: { signal: `level ${index}` } },
                ...(index < 6 ? [{ id: "send", nodeType: START, config: { signal: `level ${index + 1}` } }] : [{ id: "note", nodeType: "workflow/utility/variables", inputs: { reached: true } }]),
            ],
            edges: [{ from: "start", to: index < 6 ? "send" : "note" }],
        } as unknown as Partial<IWorkflow>);
        const links: string[] = [];
        for (let index = 1; index <= 6; index++) { links.push(await link(index)); }

        const first = await run(links[0], user);
        expect(first.status).toBe("done");
        const [fifth] = await runsOf(links[4]);
        expect((fifth.context.trigger.caller as { chain: string[] }).chain).toEqual(links.slice(0, 4));
        // The fifth level may not start a sixth: its run fails and says why.
        expect(fifth.status).toBe("failed");
        expect(fifth.error).toMatch(/at most 5 levels/);
        expect(await runsOf(links[5])).toHaveLength(0);
    });

    it("never starts a workflow a second time in the same chain", async () => {
        const user = privilegedUser();
        knownUsers(user);
        // "ping" is started by hand or by the signal "pong", and sends "ping"; "pong" answers with "pong".
        const ping = await createWorkflow("ping", {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "again", nodeType: STARTED, config: { signal: "pong" } },
                { id: "send", nodeType: START, config: { signal: "ping" } },
            ],
            edges: [{ from: "start", to: "send" }, { from: "again", to: "send" }],
        } as unknown as Partial<IWorkflow>);
        const pong = await createWorkflow("pong", {
            nodes: [
                { id: "start", nodeType: STARTED, config: { signal: "ping" } },
                { id: "send", nodeType: START, config: { signal: "pong" } },
            ],
            edges: [{ from: "start", to: "send" }],
        } as unknown as Partial<IWorkflow>);

        const first = await run(ping, user);
        expect(first.status).toBe("done");
        const pongRuns = await runsOf(pong);
        expect(pongRuns).toHaveLength(1);
        expect(pongRuns[0].status).toBe("failed");
        expect(pongRuns[0].error).toMatch(/already part of this chain/);
        // Only the run started by hand exists.
        expect(await runsOf(ping)).toHaveLength(1);
    });

    it("refuses to save a trigger or a node without a signal, and two triggers of one workflow on the same signal", async () => {
        await expect(createWorkflow("nosignal", {
            nodes: [{ id: "start", nodeType: STARTED, config: {} }],
            edges: [],
        } as unknown as Partial<IWorkflow>)).rejects.toThrow(/signal/);
        await expect(createWorkflow("nosignalnode", {
            nodes: [{ id: "start", nodeType: "workflow/trigger/manual" }, { id: "send", nodeType: START, config: { signal: "  " } }],
            edges: [{ from: "start", to: "send" }],
        } as unknown as Partial<IWorkflow>)).rejects.toThrow(/signal/);
        await expect(createWorkflow("twice", {
            nodes: [
                { id: "one", nodeType: STARTED, config: { signal: "same" } },
                { id: "two", nodeType: STARTED, config: { signal: " same " } },
            ],
            edges: [],
        } as unknown as Partial<IWorkflow>)).rejects.toThrow(/same signal/);
    });

    it("offers both to the designer: the trigger as a trigger, the node in the logic group", () => {
        const descriptors = NodeTypeService.getInstance().getNodeTypeDescriptors();
        expect(descriptors.find((descriptor) => descriptor.id === STARTED)).toMatchObject({ trigger: true, group: "trigger", label: "Started by another workflow" });
        expect(descriptors.find((descriptor) => descriptor.id === START)).toMatchObject({ trigger: false, group: "logic", label: "Start other workflows" });
    });
});
