import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import type { IWorkflowNode } from "herp-types";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import NotificationResolver from "../../../resolvers/NotificationResolver.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import DisplayService from "../../displays/DisplayService.js";
import LayoutService from "../../layout/LayoutService.js";
import UserService from "../../user/UserService.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import { JobContext } from "./JobContext.js";
import { ShowInformationNode } from "./nodes/ShowInformationNode.js";

/**
 * @file End-to-end tests of the Show information node: a `display` task with its resolved
 * display target (no form), acknowledge resume with the default and a custom button branch,
 * save-time Display check, entity mismatch at execute, assignee fallback to the triggering user
 * and the shared delivery modes.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("Show information e2e (display task via inbox)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    const inquiries = {
        ...ConfigurationGenerator.entities.entity(),
        bundle: bundle._hid.toString(),
        name: "inquiries",
        fields: {
            customer: { ...ConfigurationGenerator.fields.fieldString(), name: "customer", label: "Customer" },
        },
    };
    const orders = {
        ...ConfigurationGenerator.entities.entity(),
        bundle: bundle._hid.toString(),
        name: "orders",
        fields: {
            customer: { ...ConfigurationGenerator.fields.fieldString(), name: "customer", label: "Customer" },
        },
    };
    /** A Display bound to an entity (no layouts — the engine only needs its binding). */
    function display(name: string, label: string, entity: string) {
        return { _hid: new HerpId("Display").toString(), type: "display", name, bundle: bundle._hid.toString(), label, entity };
    }
    const inquiryDisplay = display("inquiry_display", "Inquiry", inquiries._hid.toString());
    const inquiryDetailDisplay = display("inquiry_detail_display", "Inquiry detail", inquiries._hid.toString());
    const orderDisplay = display("order_display", "Order", orders._hid.toString());
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(inquiries);
        test.addConfiguration(orders);
        test.addConfiguration(inquiryDisplay);
        test.addConfiguration(inquiryDetailDisplay);
        test.addConfiguration(orderDisplay);
        await test.enableMongoAdapter();
        await test.beforeAll();
        await LayoutService.getInstance().init();
        await DisplayService.getInstance().reload();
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

    /** A user whose personal role is the generator's "Admin" role (username = role title), so an
     *  empty assignee resolves to `user.roles[0]`. */
    function actingUser(): User {
        return test.createUser({ ...ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]), username: "Admin" });
    }

    async function createShowWorkflow(extras: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
        extraNodes?: Array<Record<string, unknown>>;
        extraEdges?: Array<Record<string, unknown>>;
    } = {}): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `showinfo${counter++}`,
            label: "Show inquiry",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "show1", nodeType: "workflow/data/showInformation",
                    config: { ...(extras.config ?? {}) },
                    inputs: {
                        title: "Please check the inquiry",
                        contentId: "{{context(trigger:data/inquiryHid)}}",
                        ...(extras.inputs ?? {}),
                    },
                },
                {
                    id: "after", nodeType: "workflow/utility/variables",
                    inputs: { acknowledged: "{{context(nodes:show1/button)}}" },
                },
                ...(extras.extraNodes ?? []),
            ],
            edges: [
                { from: "start", to: "show1" },
                { from: "show1", to: "after" },
                ...(extras.extraEdges ?? []),
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Trigger the workflow for a fresh inquiry and drain once. */
    async function runForInquiry(user: User, extras: Parameters<typeof createShowWorkflow>[0] = {}): Promise<{ jobId: string; inquiryHid: string }> {
        const inquiry = await ContentResolver.getInstance().createContent({
            user, bundle: "sales", entity: "inquiries", content: { customer: "ACME" },
        });
        const workflowHid = await createShowWorkflow(extras);
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { inquiryHid: String(inquiry._hid) },
        });
        await RunnerHost.getInstance().drainOnce();
        return { jobId: job!._id, inquiryHid: String(inquiry._hid) };
    }

    it("creates a display task with its target and resumes on the default acknowledge", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const { jobId, inquiryHid } = await runForInquiry(user, { config: { display: inquiryDetailDisplay._hid } });
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");

        // The inbox (wire) carries kind, target and the default OK button — no form.
        const inbox = await WorkflowTaskResolver.getInstance().getMyTasks({ user });
        expect(inbox.length).toBe(1);
        const task = inbox.data[0];
        expect(task.kind).toBe("display");
        // The keyValue storage may hand back an empty map — never a form.
        expect(task.formSchema ?? {}).toEqual({});
        expect(task.displayTarget).toEqual({ contentId: inquiryHid, display: inquiryDetailDisplay._hid });
        expect(task.buttons).toEqual([{ key: "submit", submit: true, label: "OK" }]);
        expect(task.dialogSize).toBe("large");
        expect(String(task.assigneeRole)).toBe(String(user.roles[0]));

        // Values sent along are ignored: a display task takes none.
        const result = await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: { anything: 1 } });
        expect(result).toEqual({ resumed: true });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.show1).toEqual({
            taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "submit",
        });
        expect(done?.context.vars.acknowledged).toBe("submit");
        const completed = await WorkflowTaskService.getInstance().getById(String(task._hid));
        expect(completed?.status).toBe("done");
        expect(completed?.values ?? {}).toEqual({});
    });

    it("an empty Display falls back to the entity's first display", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const { jobId, inquiryHid } = await runForInquiry(user);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.displayTarget).toEqual({ contentId: inquiryHid, display: inquiryDisplay._hid });
    });

    it("a cleared dialog size (null from the designer) keeps the large default; a picked size wins", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const cleared = await runForInquiry(user, { config: { dialogSize: null } });
        const [clearedTask] = await WorkflowTaskService.getInstance().listForJob(cleared.jobId);
        expect(clearedTask.dialogSize).toBe("large");

        const picked = await runForInquiry(user, { config: { dialogSize: "medium" } });
        const [pickedTask] = await WorkflowTaskService.getInstance().listForJob(picked.jobId);
        expect(pickedTask.dialogSize).toBe("medium");
    });

    it("a custom button fires its own branch", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const { jobId } = await runForInquiry(user, {
            config: { buttons: [{ key: "submit", label: "Seen" }, { key: "escalate", label: "Escalate", color: "error" }] },
            extraNodes: [{ id: "end1", nodeType: "workflow/utility/end", config: { status: "cancelled" } }],
            extraEdges: [{ from: "show1", fromBranch: "escalate", to: "end1" }],
        });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.buttons).toEqual([
            { key: "submit", label: "Seen", submit: true },
            { key: "escalate", label: "Escalate", submit: true, color: "error" },
        ]);

        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: {}, button: "escalate" });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("cancelled");
        expect(done?.context.nodes.show1).toEqual({
            taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "escalate",
        });
        expect(done?.nodeRuns.some((run) => run.nodeId === "after")).toBe(false);
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.button).toBe("escalate");
    });

    it("rejects an unknown Display at save", async () => {
        await expect(createShowWorkflow({ config: { display: "Display.6ad5e146fd54c876f8c63fff" } }))
            .rejects.toThrow(/references the unknown Display "Display\.6ad5e146fd54c876f8c63fff"/);
    });

    it("fails at execute when the Display belongs to another entity than the record", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const { jobId } = await runForInquiry(user, { config: { display: orderDisplay._hid } });
        const job = await JobStore.getInstance().getById(jobId);
        expect(job?.status).toBe("failed");
        expect(job?.nodeRuns.find((run) => run.nodeId === "show1")?.error)
            .toMatch(/Display "Order" shows records of another entity than contentId/);
        expect(await WorkflowTaskService.getInstance().listForJob(jobId)).toHaveLength(0);
    });

    it("an empty assignee without a trigger actor fails with a clear message", async () => {
        const node: IWorkflowNode = { id: "show1", nodeType: "workflow/data/showInformation" };
        const user = actingUser();
        await expect(new ShowInformationNode().execute({
            workflow: { name: "showspec" } as unknown as Parameters<ShowInformationNode["execute"]>[0]["workflow"],
            node,
            config: {},
            inputs: { title: "Info", contentId: "Content__sales__inquiries.6ad5e146fd54c876f8c63001" },
            context: new JobContext({ trigger: { scheduledAt: "now" }, nodes: {}, vars: {}, workflow: {} }),
            jobId: "job-without-actor",
            user,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        })).rejects.toThrow("Show information node: no assignee is set and the trigger has no acting user");
    });

    it("delivers by the shared modes and presets new nodes to the triggering device", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const notify = test.spy(NotificationResolver.getInstance(), "createNotification");
        const open = test.spy(WorkflowTaskService.getInstance(), "announceDirectOpen");

        const { jobId } = await runForInquiry(user, { config: { mode: "direct" } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect({ kind: task.kind, openOn: task.openOn }).toEqual({ kind: "display", openOn: "allDevices" });
        expect(open).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalled();

        const descriptor = NodeTypeService.getInstance().getNodeType("workflow/data/showInformation")?.describe();
        expect(descriptor?.initialConfig).toEqual({ mode: "triggerDevice" });
        expect(descriptor?.configurationSchema?.mode?.defaultValue).toBeUndefined();
        expect(descriptor?.inputSchema?.assigneeRole?.optional).toBe(true);
        expect(Object.keys(descriptor?.outputSchema ?? {})).toEqual(["taskHid", "submittedBy", "button"]);
    });
});
