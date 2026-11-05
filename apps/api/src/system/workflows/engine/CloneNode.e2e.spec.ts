import type { IWorkflow } from "../Workflow.js";
import { contentTypeOf, hidPattern } from "herp-types";
import type User from "../../user/User.js";
import type { IFieldSerial } from "../../fields/fields/FieldSerial.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import UserService from "../../user/UserService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";

/**
 * @file Clone → Create end to end through the engine: the Clone node's `content` wired into a
 * Create node saves a NEW record (own `_hid`, own serial, fresh nested item ids) in the source's
 * tenant, with the `set` override applied, while the original stays untouched.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const TENANT = "Content__system__tenants.aaaaaaaaaaaaaaaaaaaaaaaa";

interface IOfferValues {
    _hid?: string;
    title?: string;
    number?: string;
    tenant?: string;
    lines?: Array<{ _hid?: string; label?: string }>;
}

describe("Clone node e2e (clone → create)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    const numberField: IFieldSerial = {
        _hid: new HerpId("Field__serial").toString(),
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        type: "field",
        fieldType: "serial",
        name: "number",
        label: "Number",
        format: "{{generate(10;abcdef0123456789)}}",
    };

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "offers",
            disableTenantScope: false,
            fields: {
                title: ConfigurationGenerator.fields.fieldString(),
                number: numberField,
                lines: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldDocument({
                        label: ConfigurationGenerator.fields.fieldString(),
                    })),
                    options: { stableItemIds: true },
                },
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

    it("saves the clone as a new record with its own identity in the source's tenant", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const original = await ContentResolver.getInstance().createContent({
            user, bundle: "sales", entity: "offers", tenant: TENANT,
            content: { title: "Offer A", lines: [{ label: "Design" }, { label: "Print" }] },
        }) as IOfferValues;

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "duplicateoffer",
            label: "Duplicate offer",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "copy", nodeType: "workflow/data/clone",
                    config: { bundle: "sales", entity: "offers" },
                    inputs: {
                        id: "{{context(trigger:data/offerHid)}}",
                        set: { title: "Copy of {{context(trigger:data/title)}}" },
                    },
                },
                {
                    id: "save", nodeType: "workflow/data/create",
                    config: { bundle: "sales", entity: "offers" },
                    inputs: { content: "{{context(nodes:copy/content)}}" },
                },
            ],
            edges: [
                { from: "start", to: "copy" },
                { from: "copy", to: "save" },
            ],
        } as unknown as IWorkflow, "test");

        // No trigger tenant: the copy lands in the SOURCE's tenant (explicit tenant of the clone).
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: WorkflowConfigService.getInstance().getWorkflowById(workflow._hid.toString())!,
            userHid: user._hid.toString(),
            data: { offerHid: String(original._hid), title: "Offer A" },
        });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.error ?? null).toBeNull();
        expect(done?.status).toBe("done");
        expect(done?.nodeRuns.map(r => r.nodeId)).toEqual(["start", "copy", "save"]);

        const created = done!.context.nodes.save.content as IOfferValues;
        expect(created._hid).toMatch(hidPattern(contentTypeOf("sales", "offers")));
        expect(created._hid).not.toBe(String(original._hid));
        expect(created.title).toBe("Copy of Offer A");
        expect(String(created.tenant)).toBe(TENANT);
        // The create path assigned a number of its own and kept the clone's fresh line ids.
        expect(created.number).toMatch(/^[0-9a-f]{10}$/);
        expect(created.number).not.toBe(original.number);
        expect(created.lines?.map(l => l.label)).toEqual(["Design", "Print"]);
        const originalLineIds = (original.lines ?? []).map(l => l._hid);
        for (const line of created.lines ?? []) {
            expect(line._hid).toMatch(hidPattern("Item"));
            expect(originalLineIds).not.toContain(line._hid);
        }

        // Two records now; the original is unchanged.
        const all = await ContentResolver.getInstance().findContent({ user, bundle: "sales", entity: "offers" });
        expect(all.data).toHaveLength(2);
        const reread = await ContentResolver.getInstance().getContentById({
            user, bundle: "sales", entity: "offers", id: String(original._hid),
        }) as IOfferValues;
        expect(reread.title).toBe("Offer A");
        expect(reread.lines?.map(l => l._hid)).toEqual(originalLineIds);
    });

    it("fails the job at the clone node with the reason when the source cannot be read", async () => {
        const owner = privilegedUser();
        const original = await ContentResolver.getInstance().createContent({
            user: owner, bundle: "sales", entity: "offers", tenant: TENANT,
            content: { title: "Secret", lines: [{ label: "x" }] },
        });
        const stranger = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__sales__offers", ["create"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(stranger);

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "duplicatedenied",
            label: "Duplicate denied",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "copy", nodeType: "workflow/data/clone",
                    config: { bundle: "sales", entity: "offers" },
                    inputs: { id: "{{context(trigger:data/offerHid)}}" },
                },
                {
                    id: "save", nodeType: "workflow/data/create",
                    config: { bundle: "sales", entity: "offers" },
                    inputs: { content: "{{context(nodes:copy/content)}}" },
                },
            ],
            edges: [
                { from: "start", to: "copy" },
                { from: "copy", to: "save" },
            ],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: WorkflowConfigService.getInstance().getWorkflowById(workflow._hid.toString())!,
            userHid: stranger._hid.toString(),
            data: { offerHid: String(original._hid) },
        });
        await RunnerHost.getInstance().drainOnce();

        const failed = await JobStore.getInstance().getById(job!._id);
        expect(failed?.status).toBe("failed");
        const copyRun = failed?.nodeRuns.find(r => r.nodeId === "copy");
        expect(copyRun?.status).toBe("failed");
        expect(copyRun?.error).toMatch(/Clone node could not read sales\/offers record .*permission/);
        expect(failed?.nodeRuns.find(r => r.nodeId === "save")).toBeUndefined();

        const all = await ContentResolver.getInstance().findContent({ user: owner, bundle: "sales", entity: "offers" });
        expect(all.data).toHaveLength(1);
    });
});
