import type { IWorkflow } from "../Workflow.js";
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
 * Menu trigger e2e: a menu action button starts the workflow, passing the
 * acting user and the record open in the button's context. The optional
 * bundle/entity gate rejects records of other entities — server-side, the
 * button additionally disables itself via /trigger-info.
 */
describe("Menu trigger e2e", () => {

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

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
    }

    async function createMenuWorkflow(gate?: { bundle?: string; entity?: string; once?: boolean }): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `menutriggered${counter++}`,
            label: "Menu triggered",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", ...(gate ?? {}) } },
                {
                    id: "out", nodeType: "workflow/utility/variables",
                    inputs: {
                        actor: "{{context(trigger:actor)}}",
                        contentId: "{{context(trigger:contentId;defaultValue:)}}",
                    },
                },
            ],
            edges: [{ from: "start", to: "out" }],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    it("starts via the menu source and publishes actor + contentId", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const workflowHid = await createMenuWorkflow();

        const result = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go",
            { source: "menu", contentId: "Content__sales__orders.62fdfc4ef03c9f6631ad5b8f" },
        );
        expect(result.jobId).toBeTruthy();
        await RunnerHost.getInstance().drainOnce();

        const job = await JobStore.getInstance().getById(result.jobId as string);
        expect(job?.status).toBe("done");
        expect(job?.context.trigger.actor).toBe(user._hid.toString());
        expect(job?.context.trigger.contentId).toBe("Content__sales__orders.62fdfc4ef03c9f6631ad5b8f");
    });

    it("enforces the entity gate: mismatching or missing records are rejected", async () => {
        const user = privilegedUser();
        const workflowHid = await createMenuWorkflow({ bundle: "sales", entity: "orders" });

        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go",
            { source: "menu", contentId: "Content__sales__inquiries.62fdfc4ef03c9f6631ad5b8f" },
        )).rejects.toThrow(/only accepts records/);

        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go",
            { source: "menu" },
        )).rejects.toThrow(/none was passed/);

        // Matching record passes.
        const ok = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go",
            { source: "menu", contentId: "Content__sales__orders.62fdfc4ef03c9f6631ad5b8f" },
        );
        expect(ok.jobId).toBeTruthy();
    });

    it("a manual-source call cannot select the menu trigger", async () => {
        const user = privilegedUser();
        const workflowHid = await createMenuWorkflow();

        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, undefined, { source: "manual" },
        )).rejects.toThrow(/no manual trigger/);
    });

    it("trigger-info exposes the gate to the button (execute-gated)", async () => {
        const user = privilegedUser();
        const workflowHid = await createMenuWorkflow({ bundle: "sales", entity: "orders" });

        const info = await WorkflowResolver.getInstance().getTriggerInfo(workflowHid, user, { source: "menu", trigger: "go" });
        expect(info).toEqual({ disabled: false, gate: { bundle: "sales", entity: "orders" } });

        // Not even readable without the execute permission.
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        await expect(WorkflowResolver.getInstance().getTriggerInfo(workflowHid, stranger, { source: "menu" }))
            .rejects.toThrow();
    });

    it("once-per-record: an active or done run blocks, failed does not, other records pass", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const workflowHid = await createMenuWorkflow({ once: true });
        const record = "Content__sales__inquiries.62fdfc4ef03c9f6631ad5b8f";

        // Without a record a once-trigger cannot fire.
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu" },
        )).rejects.toThrow(/fires once per record/);

        const first = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: record },
        );
        expect(first.jobId).toBeTruthy();

        // The ACTIVE job already blocks the second start.
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: record },
        )).rejects.toThrow(/already ran/);

        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(first.jobId as string))?.status).toBe("done");

        // Done keeps blocking; trigger-info reports it for the button.
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: record },
        )).rejects.toThrow(/already ran/);
        const info = await WorkflowResolver.getInstance().getTriggerInfo(workflowHid, user, {
            source: "menu", trigger: "go", contentId: record,
        });
        expect(info.alreadyRan).toBe(true);

        // A different record is unaffected.
        const other = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go",
            { source: "menu", contentId: "Content__sales__inquiries.62fdfc4ef03c9f6631ad5b00" },
        );
        expect(other.jobId).toBeTruthy();

        // A cancelled/failed run releases the guard: cancel, then retrigger.
        const cancelledRecord = "Content__sales__inquiries.62fdfc4ef03c9f6631ad5b01";
        const cancelled = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: cancelledRecord },
        );
        await WorkflowResolver.getInstance().cancelJob(user, cancelled.jobId as string);
        const retry = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: cancelledRecord },
        );
        expect(retry.jobId).toBeTruthy();
    });

    it("permission chain: a key-scoped grant fires only its trigger, a base grant every one", async () => {
        const workflowHid = await createMenuWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;

        // Grant scoped to the "go" trigger of THIS workflow.
        const keyScoped = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(`Workflow__sales__${workflow.name}__go`, ["execute"]),
        ]));
        const scoped = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, keyScoped, undefined, "go", { source: "menu" },
        );
        expect(scoped.jobId).toBeTruthy();

        // The same grant does NOT cover another workflow-wide check: a
        // keyless-trigger workflow requires the base (or broader) grant.
        const otherHid = await createMenuWorkflow();
        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            otherHid, undefined, keyScoped, undefined, "go", { source: "menu" },
        )).rejects.toThrow();

        // Base grant (no key segment) fires the keyed trigger too.
        const baseGranted = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(`Workflow__sales__${workflow.name}`, ["execute"]),
        ]));
        const viaBase = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, baseGranted, undefined, "go", { source: "menu" },
        );
        expect(viaBase.jobId).toBeTruthy();
    });

    it("rejects duplicate menu-trigger keys at save time", async () => {
        await expect(WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `menuduplicate${counter++}`,
            label: "Duplicate keys",
            nodes: [
                { id: "a", nodeType: "workflow/trigger/menu", config: { key: "same" } },
                { id: "b", nodeType: "workflow/trigger/menu", config: { key: "same" } },
                { id: "out", nodeType: "workflow/utility/variables", inputs: { x: "1" } },
            ],
            edges: [{ from: "a", to: "out" }, { from: "b", to: "out" }],
        } as unknown as IWorkflow, "test")).rejects.toThrow(/share the key/);
    });
});
