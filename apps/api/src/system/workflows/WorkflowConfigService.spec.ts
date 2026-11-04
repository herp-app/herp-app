import type { IMigrationOperation, IWorkflowNode } from "herp-types";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IWorkflow } from "./Workflow.js";
import WorkflowConfigService from "./WorkflowConfigService.js";
import NodeTypeService from "./engine/NodeTypeService.js";
import { legacyWorkflowParams } from "../../../test/configTypes/legacyDescriptors.js";

/**
 * @file WorkflowConfigService: creates, updates and deletes workflows through MigrationService, its
 * save gates (the container graph, readable conditions, manual trigger keys, entity bindings, the
 * create-mode rebuild), and the `ensureWorkflow` params of a create and an update, built through the
 * registered Workflow descriptor (ConfigTypeRegistry.toParams) — the object its former hand-written
 * builder built (legacyWorkflowParams), key order included; a setting cleared to null other than the
 * description is not sent.
 */

type MigrationCall = [string, string, string, IMigrationOperation[]];

describe("WorkflowConfigService (CRUD via migration)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "wf" });

    beforeAll(async () => {
        test.addConfiguration(bundle);
        // Known entity for the entity-binding gate tests below.
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "orders",
        });
        await test.beforeAll();
        // The container-graph gate asks the registry which node types are
        // triggers — register the core types like the bootstrap does.
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    it("createWorkflow writes through MigrationService (ensureWorkflow), not the DAO", async () => {
        const nodes: IWorkflowNode[] = [
            { id: "n1", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6", position: { x: 10, y: 20 } },
            { id: "n2", nodeType: "NodeTypeMeta.60bebe3cbe2e9d6da93ce844", inputs: { message: "{{context(nodes.n1.content)}}" } },
        ];
        const edges = [{ from: "n1", to: "n2" }];

        await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "orderreminder",
            label: "Order reminder",
            concurrency: { policy: "drop" },
            nodes,
            edges,
        } as IWorkflow, "test");

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        expect(migrate).toHaveBeenCalled();
        const [, , , operations] = migrate.mock.calls[0] as MigrationCall;
        expect(operations[0].action).toBe("ensureWorkflow");
        expect(operations[0].params.name).toBe("orderreminder");
        expect(operations[0].params.concurrency).toEqual({ policy: "drop" });
        expect(operations[0].params.nodes).toEqual(nodes);
        expect(operations[0].params.edges).toEqual(edges);

        // ConfigurationDAO.set must NOT be used for writes (read-only at boot).
        expect(test.mocks.ConfigurationDAO?.set).not.toHaveBeenCalled();
    });

    it("updateWorkflow merges partially, keeps nodes, and deleteWorkflow removes via migration", async () => {
        const nodes: IWorkflowNode[] = [{ id: "n1", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6" }];
        const app = WorkflowConfigService.getInstance();
        const created = await app.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "inquiryconvert",
            label: "Inquiry to order",
            nodes,
        } as IWorkflow, "test");
        const hid = created._hid.toString();

        const updated = await app.updateWorkflow(hid, { label: "Renamed" } as IWorkflow, "test");
        expect(updated.label).toBe("Renamed");
        expect(updated.nodes).toEqual(nodes);

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        const updateCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(updateCall[3][0].action).toBe("ensureWorkflow");
        expect(updateCall[3][0].params.label).toBe("Renamed");
        expect(updateCall[3][0].params.nodes).toEqual(nodes);

        await app.deleteWorkflow(hid, "test");
        const deleteCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(deleteCall[3][0].action).toBe("removeWorkflow");
        expect(deleteCall[3][0].params.name).toBe("inquiryconvert");
        expect(app.getWorkflowById(hid)).toBeUndefined();
    });

    it("a create and an update hand the migration the params the former builder built, key order included", async () => {
        const app = WorkflowConfigService.getInstance();
        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => (migrate.mock.calls.at(-1) as MigrationCall)[3][0].params;
        const runAs = "Content__system__users.6ae0c03022deadc225d9a689";
        const nodes: IWorkflowNode[] = [
            { id: "n1", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6" },
            { id: "n2", nodeType: "NodeTypeMeta.60bebe3cbe2e9d6da93ce844" },
        ];
        const edges = [{ from: "n1", to: "n2" }];

        const created = await app.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "paramsorder",
            label: "Params order",
            description: "Keeps its params",
            icon: "bolt",
            debug: true,
            concurrency: { policy: "drop" },
            timeout: 60,
            runAs,
            nodes,
            edges,
        } as IWorkflow, "test");
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyWorkflowParams(created.values, "wf")));
        expect(createParams).toStrictEqual(legacyWorkflowParams(created.values, "wf"));
        expect(createParams).toMatchObject({ bundle: "wf", label: "Params order", debug: true, timeout: 60, runAs, nodes, edges });

        // `false` and `[]` stay in the document and travel as they are: the writer takes them as clears.
        const updated = await app.updateWorkflow(created._hid.toString(), {
            ...created.cloneValues(), label: "Params kept", debug: false, edges: [],
        }, "test");
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyWorkflowParams(updated.values, "wf")));
        expect(updateParams).toStrictEqual(legacyWorkflowParams(updated.values, "wf"));
        expect(updateParams).toMatchObject({ label: "Params kept", debug: false, edges: [], runAs, nodes });

        // The values before stay out of it but for the description: a null icon or runAs takes the key
        // out of the document, and it is not sent, as the former builder did not send it, so the yml keeps the key.
        const cleared = await app.updateWorkflow(created._hid.toString(), {
            ...updated.cloneValues(), icon: null, runAs: null,
        } as unknown as IWorkflow, "test");
        const clearedParams = lastParams();
        expect(cleared.values.icon).toBeUndefined();
        expect(Object.entries(clearedParams)).toEqual(Object.entries(legacyWorkflowParams(cleared.values, "wf")));
        expect(clearedParams).toStrictEqual(legacyWorkflowParams(cleared.values, "wf"));
        expect(clearedParams.icon).toBeUndefined();
        expect(clearedParams.runAs).toBeUndefined();
    });

    it("rejects nested containers (a child that itself has children)", async () => {
        await expect(WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "nestedloops",
            label: "Nested loops",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "outer", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "inner", nodeType: "workflow/logic/forEach", parent: "outer", inputs: { items: "{{context(loop:item)}}" } },
                { id: "leaf", nodeType: "workflow/utility/value", parent: "inner", inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "outer" }],
        } as IWorkflow, "test")).rejects.toThrow("nested containers are not supported");
    });

    it("rejects edges crossing a container boundary and unknown parents", async () => {
        const app = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Boundary",
        };

        // Child → outside sibling of another scope.
        await expect(app.createWorkflow({
            ...base,
            name: "boundaryedge",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "pick", nodeType: "workflow/utility/value", parent: "loop", inputs: { v: 1 } },
                { id: "after", nodeType: "workflow/utility/value", inputs: { v: 2 } },
            ] as IWorkflowNode[],
            edges: [
                { from: "start", to: "loop" },
                { from: "pick", to: "after" },
            ],
        } as IWorkflow, "test")).rejects.toThrow("crosses a container boundary");

        // Parent referencing a node that does not exist.
        await expect(app.createWorkflow({
            ...base,
            name: "ghostparent",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "orphan", nodeType: "workflow/utility/value", parent: "ghost", inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow('references the unknown container "ghost"');

        // Container ↔ child edges: the runtime ignores them everywhere, so
        // they are rejected instead of faking a semantic that does not exist.
        await expect(app.createWorkflow({
            ...base,
            name: "containerchildedge",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "pick", nodeType: "workflow/utility/value", parent: "loop", inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [
                { from: "start", to: "loop" },
                { from: "loop", to: "pick" },
            ],
        } as IWorkflow, "test")).rejects.toThrow("crosses a container boundary");
    });

    it("rejects trigger nodes placed inside a container", async () => {
        await expect(WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "triggerinloop",
            label: "Trigger in loop",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "innerTrigger", nodeType: "workflow/trigger/manual", parent: "loop" },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "loop" }],
        } as IWorkflow, "test")).rejects.toThrow('trigger node "innerTrigger" cannot be placed inside container "loop"');
    });

    it("rejects unreadable conditions at write time (If/While/Switch/scheduled query)", async () => {
        const app = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Conditions gate",
        };

        await expect(app.createWorkflow({
            ...base,
            name: "brokenif",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "if1", nodeType: "workflow/logic/if", config: { conditions: "{not json" } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "if1" }],
        } as IWorkflow, "test")).rejects.toThrow('node "if1" has invalid conditions');

        await expect(app.createWorkflow({
            ...base,
            name: "brokenswitch",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "sw1", nodeType: "workflow/logic/switch",
                    config: { cases: [{ branch: "a", conditions: 42 }] },
                },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "sw1" }],
        } as IWorkflow, "test")).rejects.toThrow('node "sw1" has invalid conditions in case "a"');

        // Valid shapes still pass: plain objects, JSON strings, absence.
        await expect(app.createWorkflow({
            ...base,
            name: "validconditions",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "if1", nodeType: "workflow/logic/if", config: { conditions: '{"trigger.data.v":{"$gt":1}}' } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "if1" }],
        } as IWorkflow, "test")).resolves.toBeDefined();
    });

    it("gates manual trigger keys: duplicates and multiple keyless reject, valid setups pass", async () => {
        const app = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Manual keys",
        };

        // Duplicate non-empty keys (trimmed comparison) are rejected.
        await expect(app.createWorkflow({
            ...base,
            name: "dupkeys",
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "scan" } },
                { id: "m2", nodeType: "workflow/trigger/manual", config: { key: " scan " } },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow('share the key "scan"');

        // More than one manual trigger with any key empty is rejected.
        await expect(app.createWorkflow({
            ...base,
            name: "keylesspair",
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "scan" } },
                { id: "m2", nodeType: "workflow/trigger/manual" },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow("several manual triggers require distinct keys");

        // A single keyless manual trigger stays valid.
        await expect(app.createWorkflow({
            ...base,
            name: "singlekeyless",
            nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).resolves.toBeDefined();

        // Several manual triggers with distinct keys stay valid.
        await expect(app.createWorkflow({
            ...base,
            name: "distinctkeys",
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "scan" } },
                { id: "m2", nodeType: "workflow/trigger/manual", config: { key: "button" } },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).resolves.toBeDefined();
    });

    it("gates entity bindings: unknown bundle/entity reject, valid/expression/empty pass", async () => {
        const app = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Entity bindings",
        };
        const flow = (name: string, config: Record<string, unknown>, nodeType = "workflow/data/fetch") => ({
            ...base,
            name,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "n1", nodeType, config, inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "n1" }],
        } as unknown as IWorkflow);

        // Valid bundle + entity pass.
        await expect(app.createWorkflow(flow("bindingsvalid", { bundle: "wf", entity: "orders" }), "test"))
            .resolves.toBeDefined();

        // Unknown entity in an existing bundle is rejected.
        await expect(app.createWorkflow(flow("bindingsbadentity", { bundle: "wf", entity: "ghosts" }), "test"))
            .rejects.toThrow('node "n1" references the unknown entity "ghosts" in bundle "wf"');

        // Unknown bundle is rejected.
        await expect(app.createWorkflow(flow("bindingsbadbundle", { bundle: "nope", entity: "orders" }), "test"))
            .rejects.toThrow('node "n1" references the unknown bundle "nope"');

        // Entity without bundle (contentEvent) must exist in at least one bundle.
        await expect(app.createWorkflow(
            flow("bindingseventknown", { entity: "orders", actions: ["create"] }, "workflow/trigger/contentEvent"), "test",
        )).resolves.toBeDefined();
        await expect(app.createWorkflow(
            flow("bindingseventghost", { entity: "ghosts", actions: ["create"] }, "workflow/trigger/contentEvent"), "test",
        )).rejects.toThrow('node "n1" references the unknown entity "ghosts"');

        // {{...}} expressions resolve at runtime and are skipped.
        await expect(app.createWorkflow(
            flow("bindingsexpression", { bundle: "{{context(trigger:bundle)}}", entity: "{{context(trigger:entity)}}" }), "test",
        )).resolves.toBeDefined();

        // Empty values are allowed (other gates / runtime own those).
        await expect(app.createWorkflow(flow("bindingsempty", { bundle: "", entity: "" }), "test"))
            .resolves.toBeDefined();
    });

    it("updateWorkflow rejects nodes that would not survive the create-mode rebuild at boot", async () => {
        const app = WorkflowConfigService.getInstance();
        const created = await app.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "bootsafe",
            label: "Boot safe",
        } as IWorkflow, "test");

        await expect(app.updateWorkflow(created._hid.toString(), {
            ...created.cloneValues(),
            nodes: [{ nodeType: "NodeTypeMeta.x" } as IWorkflowNode], // missing required id
        }, "test")).rejects.toThrow();
    });
});
