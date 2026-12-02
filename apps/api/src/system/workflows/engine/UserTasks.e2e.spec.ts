import type { IWorkflow } from "../Workflow.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver.js";
import { registerWorkflowTaskCollaborationHost } from "../../workflows/tasks/WorkflowTaskCollaborationHost.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowSchema from "../WorkflowSchema.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";
import type User from "../../user/User.js";
import NotificationResolver from "../../../resolvers/NotificationResolver.js";
import ContentService from "../../content/ContentService.js";
import { JobContext } from "./JobContext.js";
import { resolveAssignee } from "./nodes/userTaskNode.js";
import { WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY } from "../tasks/WorkflowTaskService.js";

/**
 * @file End-to-end tests of the Ask-user-input node through the inbox: suspend, task delivery
 * per "Open automatically" mode (open event / notification), assignee fallback to the
 * triggering user, buttons, prefill, collaboration room, per-kind submission (display tasks
 * take no values), user input never resolving expressions, cancellation (by an admin, and by an
 * assignee when the node allows it) and generic resume.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * End to end: an inquiry becomes an order
 * once a user completes the "Ask user input" task. The flow fetches the
 * inquiry, suspends on a user task whose title carries a resolved expression,
 * and — woken by the inbox submission — creates the order with the submitted
 * quantity.
 */
describe("User tasks e2e (ask user input via inbox)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "inquiries",
            fields: {
                customer: { ...ConfigurationGenerator.fields.fieldString(), name: "customer", label: "Customer" },
                quantity: { ...ConfigurationGenerator.fields.fieldNumber(), name: "quantity", label: "Quantity", optional: true },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "orders",
            fields: {
                customer: { ...ConfigurationGenerator.fields.fieldString(), name: "customer", label: "Customer" },
                quantity: { ...ConfigurationGenerator.fields.fieldNumber(), name: "quantity", label: "Quantity" },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        registerWorkflowTaskCollaborationHost();
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
    }

    /** The ask node's `formSchema` in the two accepted shapes: the inline
     *  designer's IWorkflowUserForm blob (default — the designer's storage
     *  format) or the legacy plain field-definition map. */
    function askFormSchema(shape: "blob" | "legacy"): Record<string, unknown> {
        const quantity = {
            ...ConfigurationGenerator.fields.fieldNumber(),
            _hid: "Field__number.6a00000000000000000000e0",
            name: "quantity",
            label: "Quantity",
        };
        if (shape === "legacy") { return { quantity }; }
        return {
            fields: [quantity],
            form: {
                _hid: "Form.workflowUserForm",
                type: "form",
                bundle: bundle._hid.toString(),
                name: "workflowUserForm",
                label: "User input form",
                entity: {
                    _hid: "Entity.workflowUserForm",
                    type: "entity",
                    bundle: bundle._hid.toString(),
                    name: "workflowUserForm",
                    label: "Form fields",
                    // Flat blob shape: names → hid strings into `fields`.
                    fields: { quantity: String(quantity._hid) },
                },
                layouts: [],
            },
            widgets: [],
        };
    }

    async function createOrderWorkflow(
        assigneeRoleHid: string,
        formShape: "blob" | "legacy" = "blob",
        askExtras: {
            config?: Record<string, unknown>;
            inputs?: Record<string, unknown>;
            extraNodes?: Array<Record<string, unknown>>;
            extraEdges?: Array<Record<string, unknown>>;
            /** Workflow-level settings, e.g. `cancellable`. */
            workflow?: Record<string, unknown>;
        } = {},
    ): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `completeorder${counter++}`,
            label: "Complete order",
            ...(askExtras.workflow ?? {}),
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "inquiry", nodeType: "workflow/data/fetch",
                    config: { bundle: "sales", entity: "inquiries" },
                    inputs: { id: "{{context(trigger:data/inquiryHid)}}" },
                },
                {
                    id: "ask1", nodeType: "workflow/data/askUser",
                    config: {
                        formSchema: askFormSchema(formShape),
                        ...(askExtras.config ?? {}),
                    },
                    inputs: {
                        title: "Complete order for {{context(nodes:inquiry/content/customer)}}",
                        assigneeRole: assigneeRoleHid,
                        ...(askExtras.inputs ?? {}),
                    },
                },
                {
                    id: "order", nodeType: "workflow/data/create",
                    config: { bundle: "sales", entity: "orders" },
                    inputs: {
                        content: {
                            customer: "{{context(nodes:inquiry/content/customer)}}",
                            quantity: "{{context(nodes:ask1/values/quantity)}}",
                        },
                    },
                },
                ...(askExtras.extraNodes ?? []),
            ],
            edges: [
                { from: "start", to: "inquiry" },
                { from: "inquiry", to: "ask1" },
                { from: "ask1", to: "order" },
                ...(askExtras.extraEdges ?? []),
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Trigger the workflow for a fresh inquiry and drain until it suspends
     *  on the ask node. Returns the suspended job's id. */
    async function suspendOnAskNode(
        user: User,
        formShape: "blob" | "legacy" = "blob",
        askExtras: Parameters<typeof createOrderWorkflow>[2] = {},
    ): Promise<string> {
        const inquiry = await ContentResolver.getInstance().createContent({
            user, bundle: "sales", entity: "inquiries",
            content: { customer: "ACME", quantity: 3 },
        });
        const workflowHid = await createOrderWorkflow(String(user.roles[0]), formShape, askExtras);
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { inquiryHid: String(inquiry._hid) },
        });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(job!._id))?.status).toBe("suspended");
        return job!._id;
    }

    it("suspends on the ask node, delivers the task, and completes on submit", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await suspendOnAskNode(user);
        const suspended = await JobStore.getInstance().getById(jobId);
        expect(suspended?.waitState?.reason).toBe("userTask");
        expect(suspended?.waitState?.token).toBeTruthy();

        // The inbox delivers the task with the title expression resolved and
        // WITHOUT the correlation token (the resume gate must never leak).
        const inbox = await WorkflowTaskResolver.getInstance().getMyTasks({ user });
        expect(inbox.length).toBe(1);
        const task = inbox.data[0];
        expect(task.title).toBe("Complete order for ACME");
        expect(task.status).toBe("open");
        expect(task.jobId).toBe(jobId);
        expect("token" in task).toBe(false);

        const result = await WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { quantity: 5 },
        });
        expect(result).toEqual({ resumed: true });

        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("done");
        // The resumed ask node published the submission to the context.
        expect(done?.context.nodes.ask1).toEqual({
            values: { quantity: 5 },
            taskHid: String(task._hid),
            submittedBy: user._hid.toString(),
            button: "submit",
        });

        const orders = await ContentResolver.getInstance().findContent({
            user, bundle: "sales", entity: "orders",
        });
        expect(orders.data).toHaveLength(1);
        expect(orders.data[0].customer).toBe("ACME");
        expect(orders.data[0].quantity).toBe(5);

        // The task is completed with the submitted values and leaves the inbox.
        const completed = await WorkflowTaskService.getInstance().getById(String(task._hid));
        expect(completed?.status).toBe("done");
        expect(completed?.values).toEqual({ quantity: 5 });
        expect(String(completed?.submittedBy)).toBe(user._hid.toString());
        expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user })).length).toBe(0);
    });

    it("still accepts the legacy plain field-definition formSchema", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await suspendOnAskNode(user, "legacy");
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.status).toBe("open");

        await WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { quantity: 4 },
        });
        await RunnerHost.getInstance().drainOnce();

        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("done");
        const orders = await ContentResolver.getInstance().findContent({
            user, bundle: "sales", entity: "orders",
        });
        expect(orders.data).toHaveLength(1);
        expect(orders.data[0].quantity).toBe(4);
    });

    it("hides and refuses the task for users without the assignee role", async () => {
        const assignee = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(assignee);
        const jobId = await suspendOnAskNode(assignee);

        // Different personal role — not an assignee.
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));

        expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user: stranger })).data).toHaveLength(0);

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect((await WorkflowTaskResolver.getInstance().getTaskById({ user: stranger, id: String(task._hid) }))).toBeUndefined();
        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user: stranger, id: String(task._hid), values: { quantity: 1 },
        })).rejects.toThrow();

        // Nothing happened: the task stays open, the job stays suspended.
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.status).toBe("open");
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("a USER hid as assigneeRole resolves to that user's personal role", async () => {
        // Personal role convention: the role titled like the username. The
        // generator's role is titled "Admin" — align the username.
        const user = test.createUser({ ...ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]), username: "Admin" });
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        // The trigger's actor IS the user hid — the node maps it to the role.
        const jobId = await suspendOnAskNode(user, "blob", {
            inputs: { assigneeRole: "{{context(trigger:actor)}}" },
        });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(String(task.assigneeRole)).toBe(String(user.roles[0]));
        // …and therefore lands in the user's own inbox.
        expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user })).length).toBe(1);
    });

    it("carries the node's dialog size onto the task, small when unset or unknown", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const wide = await suspendOnAskNode(user, "blob", { config: { dialogSize: "full" } });
        const plain = await suspendOnAskNode(user, "blob");
        const odd = await suspendOnAskNode(user, "blob", { config: { dialogSize: "gigantic" } });

        const sizeOf = async (jobId: string) => (await WorkflowTaskService.getInstance().listForJob(jobId))[0]?.dialogSize;
        expect(await sizeOf(wide)).toBe("full");
        expect(await sizeOf(plain)).toBe("small");
        expect(await sizeOf(odd)).toBe("small");
    });

    it("resolves {{…}} expressions inside the formSchema at task-create time", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "legacy", {
            config: {
                formSchema: {
                    quantity: {
                        ...ConfigurationGenerator.fields.fieldNumber(),
                        _hid: "Field__number.6a00000000000000000000e1",
                        name: "quantity",
                        // Mixed template → string; single expression keeps
                        // the RAW type of the context value (number 3).
                        label: "Amount for {{context(nodes:inquiry/content/customer)}}",
                        defaultValue: "{{context(nodes:inquiry/content/quantity)}}",
                    },
                },
            },
        });

        // The task stores the MATERIALIZED schema — rendering and submit
        // validation see the resolved form.
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        const stored = (task.formSchema as Record<string, Record<string, unknown>>).quantity;
        expect(stored.label).toBe("Amount for ACME");
        expect(stored.defaultValue).toBe(3);
    });

    it("materializes reference option filters — a $in hid list stays a real array", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const hids = ["Content__masterdata__customers.000000000000000000000001", "Content__masterdata__customers.000000000000000000000002"];
        const jobId = await suspendOnAskNode(user, "legacy", {
            config: {
                formSchema: {
                    customer: {
                        _hid: "Field__reference.6a00000000000000000000e2",
                        type: "field",
                        bundle: bundle._hid.toString(),
                        name: "customer",
                        fieldType: "reference",
                        label: "Customer",
                        optional: true,
                        reference: {
                            type: "Content__masterdata__customers",
                            // The expression sits INSIDE the JSON string — a
                            // naive string resolution would comma-join the
                            // array and break the JSON.
                            filter: '{"fields": {"_hid": {"$in": "{{context(vars:hids)}}"}}}',
                        },
                    },
                },
            },
            extraNodes: [
                { id: "list1", nodeType: "workflow/utility/variables", inputs: { hids } },
            ],
            extraEdges: [
                { from: "start", to: "list1" },
                { from: "list1", to: "ask1" },
            ],
        });

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        const stored = (task.formSchema as Record<string, { reference?: { filter?: string } }>).customer;
        expect(JSON.parse(stored.reference?.filter ?? "")).toEqual({
            fields: { _hid: { $in: hids } },
        });
    });

    it("initialValues: the task carries the prefill resolved against the job context", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "blob", {
            inputs: { initialValues: { quantity: "{{context(nodes:inquiry/content/quantity)}}" } },
        });

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        // The prefill resolved against the job context (inquiry quantity 3).
        expect(task.initialValues).toEqual({ quantity: 3 });
    });

    it("a dismiss button completes without values, fires its branch and an End node cancels the job", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "blob", {
            config: {
                buttons: [
                    { key: "submit", label: "Save", submit: true },
                    { key: "decline", label: "Abbrechen", submit: false, color: "error", icon: "close" },
                ],
            },
            extraNodes: [
                { id: "end1", nodeType: "workflow/utility/end", config: { status: "cancelled" } },
            ],
            extraEdges: [
                { from: "ask1", fromBranch: "decline", to: "end1" },
            ],
        });

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        // The task carries the effective ordered button list.
        expect(task.buttons).toEqual([
            { key: "submit", label: "Save", submit: true },
            { key: "decline", label: "Abbrechen", submit: false, color: "error", icon: "close" },
        ]);

        // Dismiss: no values, no validation — the required quantity stays empty.
        const result = await WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: {}, button: "decline",
        });
        expect(result).toEqual({ resumed: true });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        // The decline branch ran into the End node — the job ends cancelled,
        // the order create on the default branch never ran.
        expect(done?.status).toBe("cancelled");
        expect(done?.context.nodes.ask1).toEqual({
            values: {}, taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "decline",
        });
        expect(done?.nodeRuns.find((run) => run.nodeId === "end1")?.status).toBe("done");
        expect(done?.nodeRuns.some((run) => run.nodeId === "order")).toBe(false);

        const completed = await WorkflowTaskService.getInstance().getById(String(task._hid));
        expect(completed?.status).toBe("done");
        expect(completed?.button).toBe("decline");
    });

    it("an unknown button key falls back to the validating submit button", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);

        // Fallback = submit semantics: empty values fail the required check.
        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: {}, button: "made-up",
        })).rejects.toThrow();
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("prefill entries that resolve to nothing are pruned, not an error", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        // `street` uses an EMPTY fallback on an absent context path — the
        // expression resolves to undefined; the task must still be created
        // with only the resolvable prefill.
        const jobId = await suspendOnAskNode(user, "blob", {
            inputs: {
                initialValues: {
                    quantity: "{{context(nodes:inquiry/content/quantity)}}",
                    street: "{{context(nodes:inquiry/content/no/such/path;)}}",
                    note: null,
                },
            },
        });

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.status).toBe("open");
        expect(task.initialValues).toEqual({ quantity: 3 });
    });

    it("a dismiss submit is refused for non-assignees", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "blob", {
            config: { buttons: [{ key: "submit" }, { key: "decline", submit: false }] },
        });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user: stranger, id: String(task._hid), values: {}, button: "decline",
        })).rejects.toThrow();
        // Untouched: job still suspended, task still open.
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("opens the task collaboration room for assignees only (room id = task hid)", async () => {
        const assignee = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
            ContentGenerator.users.permission("FormCollaboration", ["all"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(assignee);
        const jobId = await suspendOnAskNode(assignee);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);

        const room = await FormCollaborationResolver.getInstance().getCollaboration({
            collaborationId: String(task._hid), user: assignee,
        });
        expect(room.name).toBe(String(task._hid));
        // Same id → the whole assignee role shares ONE room.
        const again = await FormCollaborationResolver.getInstance().getCollaboration({
            collaborationId: String(task._hid), user: assignee,
        });
        expect(again).toBe(room);

        // Holder of a different role: refused despite collaboration permission.
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("FormCollaboration", ["all"]),
        ]));
        await expect(FormCollaborationResolver.getInstance().getCollaboration({
            collaborationId: String(task._hid), user: stranger,
        })).rejects.toThrow();

        // Tear the room down — its presence-cleaning interval would leak
        // out of the test worker otherwise.
        room.delete();
    });

    it("syncs edits through the task collaboration room", async () => {
        const assignee = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
            ContentGenerator.users.permission("FormCollaboration", ["all"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(assignee);
        const jobId = await suspendOnAskNode(assignee);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);

        const room = await FormCollaborationResolver.getInstance().getCollaboration({
            collaborationId: String(task._hid), user: assignee,
        });
        const userDoc = await room.join(assignee);

        // The first opener pushes the client's default document — at that
        // moment no field has registered yet (FormCollaborationEditors
        // renders before FieldsLayer), so renderedFields is empty.
        room.setInitialDocument({
            initialContent: { quantity: null },
            collaborators: [],
            renderedFields: {},
        });

        // A mounting/edited field arrives as an `add` of its full state. The
        // state's `_hid` is the FIELD's hid — in task forms a designer-minted
        // readable one (regression: the state schema parsed it as ObjectId,
        // threw, and silently dropped the entry — every fan-out patch then
        // carried EMPTY operations while the version kept climbing).
        const result = await userDoc.patch({
            fromVersion: room.version,
            toVersion: room.version + 1,
            operations: [{
                op: "add",
                path: "/renderedFields/quantity",
                value: {
                    _hid: "Field.workflow_x0",
                    path: ["quantity"], schemaPath: ["quantity"], value: 9, initialValue: null,
                    changed: true, touched: true, errorShow: false, excluded: false,
                    focus: [], edits: [],
                },
            }],
        });
        expect(result).toBe("applied");
        // The change reached the room document AND the patch history — that
        // history entry is exactly what fans out to the other sockets.
        const rendered = room.document.renderedFields as Record<string, { value?: unknown; _hid?: unknown }>;
        expect(rendered.quantity.value).toBe(9);
        expect(rendered.quantity._hid).toBe("Field.workflow_x0");
        expect(room.patchHistory).toHaveLength(1);
        expect(room.patchHistory[0].operations.length).toBeGreaterThan(0);

        room.delete();
    });

    it("rejects a second submit — the task is already done", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: { quantity: 5 } });

        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { quantity: 7 },
        })).rejects.toThrow(/not open/);

        // The first submission stands.
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.values).toEqual({ quantity: 5 });
    });

    it("cancelJob cancels the suspended job AND its open task", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);

        const result = await WorkflowResolver.getInstance().cancelJob(user, jobId);
        expect(result.cancelled).toBe(true);
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("cancelled");

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.status).toBe("cancelled");
        expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user })).length).toBe(0);
    });

    it("offers \"Cancellable\" as a workflow setting, not on the task nodes", () => {
        const schema = new WorkflowSchema().getDefinition();
        expect(schema.cancellable?.fieldType).toBe("boolean");
        for (const id of ["workflow/data/askUser", "workflow/data/showInformation", "workflow/data/scanCode",
            "workflow/data/capturePhoto", "workflow/data/scanDocument"]) {
            const config = NodeTypeService.getInstance().getNodeType(id)?.describe().configurationSchema ?? {};
            expect({ id, cancellable: config.cancellable }).toEqual({ id, cancellable: undefined });
        }
    });

    it("an assignee cancels a task of a cancellable workflow: the job and the task end cancelled", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "blob", { workflow: { cancellable: true } });

        const [task] = (await WorkflowTaskResolver.getInstance().getMyTasks({ user })).data;
        expect(task.cancellable).toBe(true);

        const result = await WorkflowTaskResolver.getInstance().cancelTask({ user, id: String(task._hid) });
        expect(result).toEqual({ cancelled: true });
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("cancelled");
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.status).toBe("cancelled");
        expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user })).length).toBe(0);
    });

    it("refuses to cancel a task of a workflow that is not cancellable", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);

        const [task] = (await WorkflowTaskResolver.getInstance().getMyTasks({ user })).data;
        expect(task.cancellable).toBeUndefined();

        await expect(WorkflowTaskResolver.getInstance().cancelTask({ user, id: String(task._hid) }))
            .rejects.toThrow(/cancelling this workflow task/);
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.status).toBe("open");
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("refuses to cancel for users without the assignee role, as if the task did not exist", async () => {
        const assignee = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(assignee);
        const jobId = await suspendOnAskNode(assignee, "blob", { workflow: { cancellable: true } });
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));

        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        await expect(WorkflowTaskResolver.getInstance().cancelTask({ user: stranger, id: String(task._hid) }))
            .rejects.toThrow(/not found/);
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("refuses to cancel a task that is no longer open", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user, "blob", { workflow: { cancellable: true } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: { quantity: 5 } });

        await expect(WorkflowTaskResolver.getInstance().cancelTask({ user, id: String(task._hid) }))
            .rejects.toThrow(/no longer open/);
    });

    it("generic resume: wrong token refused, correct token wakes the job", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);

        // Wrong token: refused, job stays suspended (store-level gate).
        const refused = await WorkflowResolver.getInstance().resumeJob(user, jobId, { token: "wrong", payload: {} });
        expect(refused.resumed).toBe(false);
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");

        // Correct token (callback channel): the job completes with
        // the payload values. The done-finish sweeps the now-orphaned open
        // inbox task to cancelled — nothing will ever consume it.
        const token = (await JobStore.getInstance().getById(jobId))?.waitState?.token;
        const resumed = await WorkflowResolver.getInstance().resumeJob(user, jobId, {
            token, payload: { values: { quantity: 2 }, taskHid: "external" },
        });
        expect(resumed.resumed).toBe(true);

        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("done");
        const [sweptTask] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(sweptTask.status).toBe("cancelled");

        const orders = await ContentResolver.getInstance().findContent({
            user, bundle: "sales", entity: "orders",
        });
        expect(orders.data).toHaveLength(1);
        expect(orders.data[0].quantity).toBe(2);
    });

    it("delivers a fresh task by the node's mode; an absent mode keeps inbox + notification", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const notify = test.spy(NotificationResolver.getInstance(), "createNotification");
        const open = test.spy(WorkflowTaskService.getInstance(), "announceDirectOpen");

        // An absent mode stores no openOn (clients tell it from "Hidden on all devices").
        const cases: Array<{ mode?: string; openOn: string | undefined; notified: number; opened: number }> = [
            { openOn: undefined, notified: 1, opened: 0 },
            { mode: "inbox", openOn: "none", notified: 1, opened: 0 },
            { mode: "direct", openOn: "allDevices", notified: 0, opened: 1 },
            { mode: "triggerDevice", openOn: "triggerDevice", notified: 0, opened: 0 },
        ];
        for (const entry of cases) {
            notify.mockClear();
            open.mockClear();
            const jobId = await suspendOnAskNode(user, "blob", entry.mode ? { config: { mode: entry.mode } } : {});
            const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
            expect({ mode: entry.mode, openOn: task.openOn, kind: task.kind }).toEqual({ mode: entry.mode, openOn: entry.openOn, kind: "form" });
            expect(notify).toHaveBeenCalledTimes(entry.notified);
            expect(open).toHaveBeenCalledTimes(entry.opened);
            // Every mode keeps the task in the assignee's inbox.
            expect((await WorkflowTaskResolver.getInstance().getMyTasks({ user })).data.some((t) => t.jobId === jobId)).toBe(true);
        }
    });

    it("presets new nodes to the triggering device without a field default", () => {
        const descriptor = NodeTypeService.getInstance().getNodeType("workflow/data/askUser")?.describe();
        expect(descriptor?.initialConfig).toEqual({ mode: "triggerDevice" });
        expect(descriptor?.configurationSchema?.mode?.defaultValue).toBeUndefined();
        expect(descriptor?.inputSchema?.assigneeRole?.optional).toBe(true);
    });

    it("an empty assignee addresses the triggering user's personal role", async () => {
        const user = test.createUser({ ...ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]), username: "Admin" });
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await suspendOnAskNode(user, "blob", { inputs: { assigneeRole: "" } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(String(task.assigneeRole)).toBe(String(user.roles[0]));
    });

    it("an empty assignee without a trigger actor fails with a clear message", async () => {
        const context = new JobContext({ trigger: { scheduledAt: "now" }, nodes: {}, vars: {}, workflow: {} });
        await expect(resolveAssignee({ raw: { assigneeRole: "" }, key: "assigneeRole", context, nodeLabel: "Ask user input node" }))
            .rejects.toThrow("Ask user input node: no assignee is set and the trigger has no acting user");
        // A configured role hid passes through untouched, actor or not.
        await expect(resolveAssignee({ raw: { assigneeRole: "Content__system__roles.6a00000000000000000000aa" }, key: "assigneeRole", context, nodeLabel: "x" }))
            .resolves.toBe("Content__system__roles.6a00000000000000000000aa");
    });

    it("publishes the trigger source into the trigger context", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);
        expect((await JobStore.getInstance().getById(jobId))?.context.trigger.source).toBe("manual");
    });

    it("a display task completes on submit without values", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await suspendOnAskNode(user);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);

        // No node creates display tasks yet: turn the stored task into one.
        const id = String(task._hid);
        const stored = await ContentService.getInstance().getByNameAndId({ bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id });
        const schema = ContentService.getInstance().getContentSchemaByName(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY);
        const { formSchema: _formSchema, ...withoutForm } = stored.values;
        await ContentService.getInstance().update(id, schema.build({ ...withoutForm, kind: "display" }, stored.values));

        // Values that would fail the old form are ignored, not validated.
        const result = await WorkflowTaskResolver.getInstance().submitTask({ user, id, values: { quantity: "not a number" } });
        expect(result).toEqual({ resumed: true });
        const completed = await WorkflowTaskService.getInstance().getById(id);
        expect(completed?.status).toBe("done");
        expect(completed?.kind).toBe("display");
        expect(completed?.values ?? {}).toEqual({});
        expect(await WorkflowTaskService.getInstance().validateTaskSubmission({ kind: "display" }, { anything: 1 })).toEqual({});
    });

    it("never resolves expressions in submitted values", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const formSchema = {
            quantity: { ...ConfigurationGenerator.fields.fieldNumber(), name: "quantity", label: "Quantity" },
            note: {
                ...ConfigurationGenerator.fields.fieldString(), name: "note", label: "Note", optional: true,
                expressions: { mode: "resolve", allowed: ["context"] },
            },
        };
        const jobId = await suspendOnAskNode(user, "legacy", { config: { formSchema } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);

        const typed = "{{context(trigger:actor)}}";
        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: { quantity: 1, note: typed } });
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.values).toEqual({ quantity: 1, note: typed });
    });
});
