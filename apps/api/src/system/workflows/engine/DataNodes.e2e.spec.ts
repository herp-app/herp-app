import type { IWorkflow } from "../Workflow.js";
import { contentTypeOf, isHidOfType } from "herp-types";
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

/**
 * @file End-to-end tests of the workflow data nodes through the Provider layer: stock booking by a
 * manual trigger, fetch and fetch list, delete, a missing create permission, the cross-tenant guard
 * and the notify node.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * Stock booking end to end. A button
 * (manual trigger) starts the job with the article and an amount; the flow
 * fetches the article, creates a stock booking and updates the article's
 * stock — all through the Provider layer with the triggering user's
 * permissions.
 */
describe("Data nodes e2e (stock booking via manual trigger)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "stock" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "articles",
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
                stock: ConfigurationGenerator.fields.fieldNumber(),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "shipments",
            // Tenant-scoped, against the generator's default: this is what pins the
            // tenant forwarding of the data nodes.
            disableTenantScope: false,
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "stockBookings",
            fields: {
                article: ConfigurationGenerator.fields.fieldString(),
                amount: ConfigurationGenerator.fields.fieldNumber(),
                note: { ...ConfigurationGenerator.fields.fieldString(), optional: true },
            },
        });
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
        ]));
    }

    async function createStockBookingWorkflow(): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `stockbooking${counter++}`,
            label: "Stock booking",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "article", nodeType: "workflow/data/fetch",
                    config: { bundle: "stock", entity: "articles" },
                    inputs: { id: "{{context(trigger:data/articleHid)}}" },
                },
                {
                    id: "booking", nodeType: "workflow/data/create",
                    config: { bundle: "stock", entity: "stockBookings" },
                    inputs: {
                        content: {
                            article: "{{context(nodes:article/content/_hid)}}",
                            amount: "{{context(trigger:data/amount)}}",
                            note: "Booked for {{context(nodes:article/content/label)}}",
                        },
                    },
                },
                {
                    id: "adjust", nodeType: "workflow/data/update",
                    config: { bundle: "stock", entity: "articles" },
                    inputs: {
                        id: "{{context(nodes:article/content/_hid)}}",
                        content: { stock: "{{context(vars:newStock)}}" },
                    },
                },
                {
                    id: "calc", nodeType: "workflow/utility/variables",
                    // There is no math node, so the new stock level comes in
                    // the trigger payload.
                    inputs: { newStock: "{{context(trigger:data/newStock)}}" },
                },
            ],
            edges: [
                { from: "start", to: "article" },
                { from: "article", to: "booking" },
                { from: "booking", to: "calc" },
                { from: "calc", to: "adjust" },
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    it("books stock end to end through the provider layer", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const article = await ContentResolver.getInstance().createContent({
            user, bundle: "stock", entity: "articles",
            content: { label: "T-Shirt XL", stock: 10 },
        });

        const workflowHid = await createStockBookingWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow,
            userHid: user._hid.toString(),
            data: { articleHid: String(article._hid), amount: 3, newStock: 7 },
        });
        expect(job?.status).toBe("pending");

        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.map(r => r.nodeId)).toEqual(["start", "article", "booking", "calc", "adjust"]);

        // The booking exists, carries resolved expressions...
        const bookings = await ContentResolver.getInstance().findContent({
            user, bundle: "stock", entity: "stockBookings",
        });
        expect(bookings.data).toHaveLength(1);
        expect(bookings.data[0].article).toBe(String(article._hid));
        expect(bookings.data[0].amount).toBe(3);
        expect(bookings.data[0].note).toBe("Booked for T-Shirt XL");
        // ...audited as the triggering user (runAs default = trigger).
        expect(String(bookings.data[0].createdBy)).toBe(user._hid.toString());

        // The article's stock was adjusted.
        const adjusted = await ContentResolver.getInstance().getContentById({
            user, bundle: "stock", entity: "articles", id: String(article._hid),
        });
        expect(adjusted.stock).toBe(7);
        // Partial update: unspecified fields survive the merge.
        expect(adjusted.label).toBe("T-Shirt XL");
    });

    it("fetch takes the first filter match, fetch list returns the filtered set", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        for (const [label, stock] of [["A", 5], ["B", 0], ["C", 12]] as const) {
            await ContentResolver.getInstance().createContent({
                user, bundle: "stock", entity: "articles", content: { label, stock },
            });
        }

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `fetchsplit${counter++}`,
            label: "Fetch split",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "one", nodeType: "workflow/data/fetch",
                    config: { bundle: "stock", entity: "articles" },
                    inputs: { filter: { _hid: "", fields: { stock: { $gt: 0 } } } },
                },
                {
                    id: "many", nodeType: "workflow/data/fetchList",
                    config: { bundle: "stock", entity: "articles", limit: 10, sortBy: "label", sortOrder: "asc" },
                    inputs: { filter: { _hid: "", fields: { stock: { $gt: 0 } } } },
                },
            ],
            edges: [
                { from: "start", to: "one" },
                { from: "one", to: "many" },
            ],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: WorkflowConfigService.getInstance().getWorkflowById(workflow._hid.toString())!,
            userHid: user._hid.toString(),
        });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        const one = done?.context.nodes.one as { content?: { label?: string } };
        expect(one.content?.label).toBe("C"); // first match in resolver order (newest first)
        const many = done?.context.nodes.many as { items?: Array<{ label?: string }>; length?: number };
        expect(many.length).toBe(2);
        expect(many.items?.map(i => i.label)).toEqual(["A", "C"]); // sorted by label asc
    });

    it("delete node soft-deletes through the provider layer", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const article = await ContentResolver.getInstance().createContent({
            user, bundle: "stock", entity: "articles",
            content: { label: "Obsolete", stock: 0 },
        });

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `wipe${counter++}`,
            label: "Wipe",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "wipe", nodeType: "workflow/data/delete",
                    config: { bundle: "stock", entity: "articles" },
                    inputs: { id: "{{context(trigger:data/articleHid)}}" },
                },
            ],
            edges: [{ from: "start", to: "wipe" }],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { articleHid: String(article._hid) },
        });
        await RunnerHost.getInstance().drainOnce();

        expect((await JobStore.getInstance().getById(job!._id))?.status).toBe("done");
        const remaining = await ContentResolver.getInstance().findContent({
            user, bundle: "stock", entity: "articles",
        });
        expect(remaining.data.map(a => String(a._hid))).not.toContain(String(article._hid));
    });

    it("fails the job when the triggering user lacks the create permission", async () => {
        const privileged = privilegedUser();
        const article = await ContentResolver.getInstance().createContent({
            user: privileged, bundle: "stock", entity: "articles",
            content: { label: "Socks", stock: 5 },
        });

        // Reader may fetch articles but not create bookings.
        const reader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__stock__articles", ["read"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(reader);

        const workflowHid = await createStockBookingWorkflow();
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!;
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow,
            userHid: reader._hid.toString(),
            data: { articleHid: String(article._hid), amount: 1, newStock: 4 },
        });

        await RunnerHost.getInstance().drainOnce();

        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        expect(failed?.error).toContain("booking");
        // The fetch ran; the create was denied by the provider layer.
        expect(failed?.nodeRuns.find(r => r.nodeId === "article")?.status).toBe("done");
        expect(failed?.nodeRuns.find(r => r.nodeId === "booking")?.status).toBe("failed");

        const bookings = await ContentResolver.getInstance().findContent({
            user: privileged, bundle: "stock", entity: "stockBookings",
        });
        expect(bookings.data).toHaveLength(0);
    });

    it("data nodes carry the trigger tenant and enforce the cross-tenant guard", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const TENANT_A = "Content__system__tenants.aaaaaaaaaaaaaaaaaaaaaaaa";
        const TENANT_B = "Content__system__tenants.bbbbbbbbbbbbbbbbbbbbbbbb";

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `shipment${counter++}`,
            label: "Shipment",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "stock", entity: "shipments" },
                    inputs: { content: { label: "Box" } },
                },
            ],
            edges: [{ from: "start", to: "make" }],
        } as unknown as IWorkflow, "test");

        // Create: the trigger's ambient tenant lands on the record.
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: {}, tenant: TENANT_A,
        });
        await RunnerHost.getInstance().drainOnce();
        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        const created = done!.context.nodes.make.content as Record<string, unknown>;
        expect(String(created.tenant)).toBe(TENANT_A);

        // Update from a foreign tenant context: the resolver guard refuses.
        const updateWorkflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `shipmentupdate${counter++}`,
            label: "Shipment update",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "rename", nodeType: "workflow/data/update",
                    config: { bundle: "stock", entity: "shipments" },
                    inputs: { id: "{{context(trigger:data/id)}}", content: { label: "Hijacked" } },
                },
            ],
            edges: [{ from: "start", to: "rename" }],
        } as unknown as IWorkflow, "test");

        const foreignJob = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: updateWorkflow, userHid: user._hid.toString(),
            data: { id: String(created._hid) }, tenant: TENANT_B,
        });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(foreignJob!._id))?.status).toBe("failed");

        // Same tenant: the update goes through.
        const ownJob = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: updateWorkflow, userHid: user._hid.toString(),
            data: { id: String(created._hid) }, tenant: TENANT_A,
        });
        await RunnerHost.getInstance().drainOnce();
        expect((await JobStore.getInstance().getById(ownJob!._id))?.status).toBe("done");
    });

    it("notify node refuses foreign roles without the Notification:create permission", async () => {
        const user = privilegedUser(); // Content:all, but NO Notification permissions
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `notifyforeign${counter++}`,
            label: "Notify foreign",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "notify", nodeType: "workflow/data/notify",
                    inputs: { recipients: ["Content__system__roles.ffffffffffffffffffffffff"], message: "hi" },
                },
            ],
            edges: [{ from: "start", to: "notify" }],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: {},
        });
        await RunnerHost.getInstance().drainOnce();

        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        expect(failed?.nodeRuns.find(r => r.nodeId === "notify")?.status).toBe("failed");
    });

    it("notify node delivers a role-scoped notification", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const roleHid = String(user.roles[0]);

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `notify${counter++}`,
            label: "Notify",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "notify", nodeType: "workflow/data/notify",
                    inputs: {
                        recipients: [roleHid],
                        title: "Stock low",
                        message: "Only {{context(trigger:data/left)}} left",
                    },
                },
            ],
            edges: [{ from: "start", to: "notify" }],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: user._hid.toString(), data: { left: 2 },
        });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        const notifications = done?.context.nodes.notify.notifications as string[];
        expect(notifications).toHaveLength(1);
        expect(isHidOfType(notifications[0], contentTypeOf("system", "notifications"))).toBe(true);
    });
});
