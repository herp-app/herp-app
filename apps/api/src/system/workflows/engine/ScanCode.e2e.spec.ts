import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import type { IWorkflowNode } from "herp-types";
import { isHidOfType } from "herp-types";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import NotificationResolver from "../../../resolvers/NotificationResolver.js";
import WorkflowTaskResolver from "../../../resolvers/WorkflowTaskResolver.js";
import UserService from "../../user/UserService.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import { JobContext } from "./JobContext.js";
import { ScanCodeNode } from "./nodes/ScanCodeNode.js";

/**
 * @file End-to-end tests of the Scan code node: a normal form task (required `code`, optional
 * `format`) with the scanner presentation hint, resume with code and format, a missing code
 * rejected by the form validation, save-time checks of formats and pattern (compile, unsafe
 * shapes, length), a custom button branch without a code, the assignee fallback to the
 * triggering user and the shared delivery modes.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

describe("Scan code e2e (form task with scanner presentation)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "warehouse" });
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

    /** A user whose personal role is the generator's "Admin" role (username = role title), so an
     *  empty assignee resolves to `user.roles[0]`. */
    function actingUser(): User {
        return test.createUser({ ...ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]), username: "Admin" });
    }

    async function createScanWorkflow(extras: {
        config?: Record<string, unknown>;
        inputs?: Record<string, unknown>;
        extraNodes?: Array<Record<string, unknown>>;
        extraEdges?: Array<Record<string, unknown>>;
    } = {}): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `scancode${counter++}`,
            label: "Scan a pallet",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "scan1", nodeType: "workflow/data/scanCode",
                    config: { ...(extras.config ?? {}) },
                    inputs: { title: "Scan the pallet label", ...(extras.inputs ?? {}) },
                },
                {
                    id: "after", nodeType: "workflow/utility/variables",
                    inputs: { scanned: "{{context(nodes:scan1/code)}}" },
                },
                ...(extras.extraNodes ?? []),
            ],
            edges: [
                { from: "start", to: "scan1" },
                { from: "scan1", to: "after" },
                ...(extras.extraEdges ?? []),
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Trigger the workflow manually and drain once (the job parks on the scan task). */
    async function runScan(user: User, extras: Parameters<typeof createScanWorkflow>[0] = {}): Promise<string> {
        const workflowHid = await createScanWorkflow(extras);
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: user._hid.toString(), data: {} });
        await RunnerHost.getInstance().drainOnce();
        return job!._id;
    }

    it("creates a form task with the code form and the scanner presentation, and resumes with code and format", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await runScan(user, { config: { formats: ["ean13", "qr", "ean13"], pattern: "\\d{13}", mode: "triggerDevice" } });
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");

        const inbox = await WorkflowTaskResolver.getInstance().getMyTasks({ user });
        expect(inbox.length).toBe(1);
        const task = inbox.data[0];
        expect(task.kind).toBe("form");
        expect(task.openOn).toBe("triggerDevice");
        const form = task.formSchema as Record<string, { fieldType: string; optional?: boolean }>;
        expect(Object.keys(form)).toEqual(["code", "format"]);
        expect(form.code.fieldType).toBe("string");
        expect(form.code.optional ?? false).toBe(false);
        expect(form.format.fieldType).toBe("string");
        expect(form.format.optional).toBe(true);
        expect(task.presentation).toEqual({
            renderer: "scanner",
            field: "code",
            options: { formatField: "format", formats: ["ean13", "qr"], pattern: "\\d{13}" },
        });
        expect(task.buttons).toEqual([{ key: "submit", submit: true }]);
        expect(String(task.assigneeRole)).toBe(String(user.roles[0]));

        const result = await WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { code: "4006381333931", format: "ean13" },
        });
        expect(result).toEqual({ resumed: true });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("done");
        expect(done?.context.nodes.scan1).toEqual({
            code: "4006381333931", format: "ean13",
            taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "submit",
        });
        expect(done?.context.vars.scanned).toBe("4006381333931");
    });

    it("a typed code without format resumes without a format; no hints means every format", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await runScan(user, { config: { formats: [], pattern: "" } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.presentation).toEqual({ renderer: "scanner", field: "code", options: { formatField: "format" } });

        // The pattern is a scanner hint only — the submission never checks it.
        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: { code: "typed by hand" } });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(jobId))?.context.nodes.scan1).toEqual({
            code: "typed by hand", taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "submit",
        });
    });

    it("rejects a submission without a code through the normal form validation", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const jobId = await runScan(user);
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { format: "qr" },
        })).rejects.toThrow();
        await expect(WorkflowTaskResolver.getInstance().submitTask({
            user, id: String(task._hid), values: { code: 42 },
        })).rejects.toThrow();
        expect((await WorkflowTaskService.getInstance().getById(String(task._hid)))?.status).toBe("open");
        expect((await JobStore.getInstance().getById(jobId))?.status).toBe("suspended");
    });

    it("rejects unknown formats at save", async () => {
        await expect(createScanWorkflow({ config: { formats: ["qr", "telepathy"] } }))
            .rejects.toThrow(/node "scan1": unknown code format\(s\) "telepathy"/);
        await expect(createScanWorkflow({ config: { formats: "qr" } }))
            .rejects.toThrow(/formats must be a list of code formats/);
    });

    it("rejects a broken, unsafe or too long pattern at save", async () => {
        await expect(createScanWorkflow({ config: { pattern: "(ab" } })).rejects.toThrow(/scan pattern does not compile/);
        await expect(createScanWorkflow({ config: { pattern: "(\\d+)+" } })).rejects.toThrow(/nested quantifiers/);
        await expect(createScanWorkflow({ config: { pattern: "(\\d|\\d{2})+X" } })).rejects.toThrow(/contains an alternation/);
        await expect(createScanWorkflow({ config: { pattern: "\\d+\\d+\\d+X" } })).rejects.toThrow(/overlapping atoms/);
        await expect(createScanWorkflow({ config: { pattern: "(a)\\1" } })).rejects.toThrow(/backreference/);
        await expect(createScanWorkflow({ config: { pattern: "(?<=A)\\d+" } })).rejects.toThrow(/lookahead or lookbehind/);
        await expect(createScanWorkflow({ config: { pattern: "a".repeat(201) } })).rejects.toThrow(/longer than 200 characters/);
        await expect(createScanWorkflow({ config: { pattern: 5 } })).rejects.toThrow(/pattern must be a text/);
        expect(isHidOfType(await createScanWorkflow({ config: { pattern: "PAL-(\\d{3}-){2}\\d{4}" } }), "Workflow")).toBe(true);
    });

    it("a custom button completes without a code and fires its own branch", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const jobId = await runScan(user, {
            config: { buttons: [{ key: "submit", label: "Take" }, { key: "noLabel", label: "No label", submit: true, color: "warning" }] },
            extraNodes: [{ id: "end1", nodeType: "workflow/utility/end", config: { status: "cancelled" } }],
            extraEdges: [{ from: "scan1", fromBranch: "noLabel", to: "end1" }],
        });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        // Custom buttons never submit the form, whatever the config says.
        expect(task.buttons).toEqual([
            { key: "submit", label: "Take", submit: true },
            { key: "noLabel", label: "No label", submit: false, color: "warning" },
        ]);

        await WorkflowTaskResolver.getInstance().submitTask({ user, id: String(task._hid), values: {}, button: "noLabel" });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(jobId);
        expect(done?.status).toBe("cancelled");
        expect(done?.context.nodes.scan1).toEqual({
            taskHid: String(task._hid), submittedBy: user._hid.toString(), button: "noLabel",
        });
        expect(done?.nodeRuns.some((run) => run.nodeId === "after")).toBe(false);
    });

    it("an empty assignee without a trigger actor fails with a clear message", async () => {
        const node: IWorkflowNode = { id: "scan1", nodeType: "workflow/data/scanCode" };
        await expect(new ScanCodeNode().execute({
            workflow: { name: "scanspec" } as unknown as Parameters<ScanCodeNode["execute"]>[0]["workflow"],
            node,
            config: {},
            inputs: { title: "Scan", assigneeRole: "" },
            context: new JobContext({ trigger: { scheduledAt: "now" }, nodes: {}, vars: {}, workflow: {} }),
            jobId: "job-without-actor",
            user: actingUser(),
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        })).rejects.toThrow("Scan code node: no assignee is set and the trigger has no acting user");
    });

    it("delivers by the shared modes and describes itself for the designer", async () => {
        const user = actingUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const notify = test.spy(NotificationResolver.getInstance(), "createNotification");
        const open = test.spy(WorkflowTaskService.getInstance(), "announceDirectOpen");

        const jobId = await runScan(user, { config: { mode: "direct" } });
        const [task] = await WorkflowTaskService.getInstance().listForJob(jobId);
        expect(task.openOn).toBe("allDevices");
        expect(open).toHaveBeenCalledTimes(1);
        expect(notify).not.toHaveBeenCalled();

        const descriptor = NodeTypeService.getInstance().getNodeType("workflow/data/scanCode")?.describe();
        expect(descriptor?.group).toBe("data");
        expect(descriptor?.icon).toBe("qr_code_scanner");
        expect(descriptor?.initialConfig).toEqual({ mode: "triggerDevice" });
        expect(descriptor?.configurationSchema?.mode?.defaultValue).toBeUndefined();
        expect(Object.keys(descriptor?.configurationSchema ?? {})).toEqual(["formats", "pattern", "mode", "buttons"]);
        expect(descriptor?.inputSchema?.assigneeRole?.optional).toBe(true);
        expect(Object.keys(descriptor?.outputSchema ?? {})).toEqual(["code", "format", "taskHid", "submittedBy", "button"]);
    });
});
