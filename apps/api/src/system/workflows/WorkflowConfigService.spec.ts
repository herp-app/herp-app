import type { IMigrationOperation, IWorkflowNode } from "herp-types";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IWorkflow } from "./Workflow.js";
import WorkflowConfigService from "./WorkflowConfigService.js";
import NodeTypeService from "./engine/NodeTypeService.js";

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
        const service = WorkflowConfigService.getInstance();
        const created = await service.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "inquiryconvert",
            label: "Inquiry to order",
            nodes,
        } as IWorkflow, "test");
        const hid = created._hid.toString();

        const updated = await service.updateWorkflow(hid, { label: "Renamed" } as IWorkflow, "test");
        expect(updated.label).toBe("Renamed");
        expect(updated.nodes).toEqual(nodes);

        const migrate = test.mocks.MigrationService.createAndApplyMigration;
        const updateCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(updateCall[3][0].action).toBe("ensureWorkflow");
        expect(updateCall[3][0].params.label).toBe("Renamed");
        expect(updateCall[3][0].params.nodes).toEqual(nodes);

        await service.deleteWorkflow(hid, "test");
        const deleteCall = migrate.mock.calls.at(-1) as MigrationCall;
        expect(deleteCall[3][0].action).toBe("removeWorkflow");
        expect(deleteCall[3][0].params.name).toBe("inquiryconvert");
        expect(service.getWorkflowById(hid)).toBeUndefined();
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
        const service = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Boundary",
        };

        // Child → outside sibling of another scope.
        await expect(service.createWorkflow({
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
        await expect(service.createWorkflow({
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
        await expect(service.createWorkflow({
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
        const service = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Conditions gate",
        };

        await expect(service.createWorkflow({
            ...base,
            name: "brokenif",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "if1", nodeType: "workflow/logic/if", config: { conditions: "{not json" }, inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "if1" }],
        } as IWorkflow, "test")).rejects.toThrow('node "if1" has invalid conditions');

        await expect(service.createWorkflow({
            ...base,
            name: "brokenswitch",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "sw1", nodeType: "workflow/logic/switch",
                    config: { cases: [{ branch: "a", conditions: 42 }] },
                    inputs: { v: 1 },
                },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "sw1" }],
        } as IWorkflow, "test")).rejects.toThrow('node "sw1" has invalid conditions in case "a"');

        // Valid shapes still pass: plain objects, JSON strings, absence.
        await expect(service.createWorkflow({
            ...base,
            name: "validconditions",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "if1", nodeType: "workflow/logic/if", config: { conditions: '{"v":{"$gt":1}}' }, inputs: { v: 1 } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "if1" }],
        } as IWorkflow, "test")).resolves.toBeDefined();
    });

    it("gates manual trigger keys: duplicates and multiple keyless reject, valid setups pass", async () => {
        const service = WorkflowConfigService.getInstance();
        const base = {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            label: "Manual keys",
        };

        // Duplicate non-empty keys (trimmed comparison) are rejected.
        await expect(service.createWorkflow({
            ...base,
            name: "dupkeys",
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "scan" } },
                { id: "m2", nodeType: "workflow/trigger/manual", config: { key: " scan " } },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow('share the key "scan"');

        // More than one manual trigger with any key empty is rejected.
        await expect(service.createWorkflow({
            ...base,
            name: "keylesspair",
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "scan" } },
                { id: "m2", nodeType: "workflow/trigger/manual" },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow("several manual triggers require distinct keys");

        // A single keyless manual trigger stays valid.
        await expect(service.createWorkflow({
            ...base,
            name: "singlekeyless",
            nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).resolves.toBeDefined();

        // Several manual triggers with distinct keys stay valid.
        await expect(service.createWorkflow({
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
        const service = WorkflowConfigService.getInstance();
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
        await expect(service.createWorkflow(flow("bindingsvalid", { bundle: "wf", entity: "orders" }), "test"))
            .resolves.toBeDefined();

        // Unknown entity in an existing bundle is rejected.
        await expect(service.createWorkflow(flow("bindingsbadentity", { bundle: "wf", entity: "ghosts" }), "test"))
            .rejects.toThrow('node "n1" references the unknown entity "ghosts" in bundle "wf"');

        // Unknown bundle is rejected.
        await expect(service.createWorkflow(flow("bindingsbadbundle", { bundle: "nope", entity: "orders" }), "test"))
            .rejects.toThrow('node "n1" references the unknown bundle "nope"');

        // Entity without bundle (contentEvent) must exist in at least one bundle.
        await expect(service.createWorkflow(
            flow("bindingseventknown", { entity: "orders", actions: ["create"] }, "workflow/trigger/contentEvent"), "test",
        )).resolves.toBeDefined();
        await expect(service.createWorkflow(
            flow("bindingseventghost", { entity: "ghosts", actions: ["create"] }, "workflow/trigger/contentEvent"), "test",
        )).rejects.toThrow('node "n1" references the unknown entity "ghosts"');

        // {{...}} expressions resolve at runtime and are skipped.
        await expect(service.createWorkflow(
            flow("bindingsexpression", { bundle: "{{context(trigger:bundle)}}", entity: "{{context(trigger:entity)}}" }), "test",
        )).resolves.toBeDefined();

        // Empty values are allowed (other gates / runtime own those).
        await expect(service.createWorkflow(flow("bindingsempty", { bundle: "", entity: "" }), "test"))
            .resolves.toBeDefined();
    });

    it("updateWorkflow rejects nodes that would not survive the create-mode rebuild at boot", async () => {
        const service = WorkflowConfigService.getInstance();
        const created = await service.createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "bootsafe",
            label: "Boot safe",
        } as IWorkflow, "test");

        await expect(service.updateWorkflow(created._hid.toString(), {
            ...created.cloneValues(),
            nodes: [{ nodeType: "NodeTypeMeta.x" } as IWorkflowNode], // missing required id
        }, "test")).rejects.toThrow();
    });
});
