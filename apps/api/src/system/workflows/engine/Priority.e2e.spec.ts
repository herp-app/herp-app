import type { WorkflowPriority } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IWorkflowJobRecord } from "./types.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import type User from "../../user/User.js";

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * @file The priority of runs end to end: a run in the background (its workflow is a background
 * workflow) starts the runs of its signals in the background, and the records it writes start
 * their workflows in the background too. A normal run, and a person's write, start normal runs.
 */
describe("Priority of runs e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "prio" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "articles",
            fields: { label: ConfigurationGenerator.fields.fieldString() },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        WorkflowTriggerService.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        return user;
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

    /** Starts a workflow by hand and runs everything that follows. */
    async function run(workflowHid: string, user: User): Promise<void> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid);
        if (!workflow) { throw new Error("the workflow is gone"); }
        await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: user._hid.toString() });
        await RunnerHost.getInstance().drainOnce();
    }

    const runsOf = (workflowHid: string): Promise<IWorkflowJobRecord[]> => JobStore.getInstance().list({ workflowHid });

    function sender(signal: string, priority: WorkflowPriority): Promise<string> {
        return createWorkflow("sender", {
            priority,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "send", nodeType: "workflow/logic/startWorkflows", config: { signal }, inputs: { data: {} } },
            ],
            edges: [{ from: "start", to: "send" }],
        });
    }

    function writer(priority: WorkflowPriority): Promise<string> {
        return createWorkflow("writer", {
            priority,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "create", nodeType: "workflow/data/create", config: { bundle: "prio", entity: "articles" }, inputs: { content: { label: "written" } } },
            ],
            edges: [{ from: "start", to: "create" }],
        });
    }

    it("starts the runs of a background run's signals in the background, those of a normal run normal", async () => {
        const user = privilegedUser();
        const listener = await createWorkflow("listener", {
            nodes: [
                { id: "start", nodeType: "workflow/trigger/startedByWorkflow", config: { signal: "recalculate" } },
                { id: "note", nodeType: "workflow/utility/variables", inputs: { seen: true } },
            ],
            edges: [{ from: "start", to: "note" }],
        });

        await run(await sender("recalculate", "background"), user);
        expect((await runsOf(listener)).map((job) => [job.status, job.priority])).toEqual([["done", "background"]]);

        await run(await sender("recalculate", "normal"), user);
        expect((await runsOf(listener)).map((job) => job.priority).sort()).toEqual(["background", "normal"]);
    });

    it("starts the workflows of a background run's writes in the background, those of a person's write normal", async () => {
        const user = privilegedUser();
        const watcher = await createWorkflow("watcher", {
            nodes: [
                { id: "saved", nodeType: "workflow/trigger/contentEvent", config: { bundle: "prio", entity: "articles", actions: ["create"] } },
                { id: "note", nodeType: "workflow/utility/variables", inputs: { seen: true } },
            ],
            edges: [{ from: "saved", to: "note" }],
        });

        await run(await writer("background"), user);
        // The trigger handler runs detached from the write.
        await new Promise((resolve) => setTimeout(resolve, 250));
        await RunnerHost.getInstance().drainOnce();
        expect((await runsOf(watcher)).map((job) => [job.status, job.priority])).toEqual([["done", "background"]]);

        await ContentResolver.getInstance().createContent({ user, bundle: "prio", entity: "articles", content: { label: "by hand" } });
        await new Promise((resolve) => setTimeout(resolve, 250));
        expect((await runsOf(watcher)).map((job) => job.priority).sort()).toEqual(["background", "normal"]);
    });
});
