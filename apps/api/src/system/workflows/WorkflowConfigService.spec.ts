import type { IMigrationOperation, IWorkflowEdge, IWorkflowNode } from "herp-types";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IWorkflow } from "./Workflow.js";
import WorkflowConfigService from "./WorkflowConfigService.js";
import NodeTypeService from "./engine/NodeTypeService.js";
import { AppNode } from "./engine/nodes/AppNode.js";
import { legacyWorkflowParams } from "../../../test/configTypes/legacyDesignerParams.js";

/**
 * @file WorkflowConfigService: creates, updates and deletes workflows through MigrationService, its
 * save gates (the container graph with nested loops up to three levels, boundary edges,
 * triggers/comments, non-container parents, parent cycles and always-suspending node types inside
 * loops; readable conditions, manual trigger keys, entity bindings, the create-mode rebuild), and
 * the `ensureWorkflow` params of a create and an update, built through the registered Workflow
 * descriptor (ConfigTypeRegistry.toParams). The params must equal legacyWorkflowParams, key order
 * included. A setting cleared to null, other than the description, is not sent.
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

    it("a create and an update send the migration the expected params, in the expected key order", async () => {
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

        // A null icon or runAs takes the key out of the document and travels as null, so the yml loses
        // it too.
        const cleared = await app.updateWorkflow(created._hid.toString(), {
            ...updated.cloneValues(), icon: null, runAs: null,
        } as unknown as IWorkflow, "test");
        const clearedParams = lastParams();
        expect(cleared.values.icon).toBeUndefined();
        expect(Object.entries(clearedParams)).toEqual(Object.entries({ ...legacyWorkflowParams(cleared.values, "wf"), icon: null, runAs: null }));
        expect(clearedParams.icon).toBeNull();
        expect(clearedParams.runAs).toBeNull();
    });

    // ── Container graph (nested loops) ──────────────────────────────────

    /** A workflow of `depth` loop containers nested into each other
     *  (c1 > c2 > … > c<depth>), the innermost holding two chained leaves. */
    function nestedLoops(name: string, depth: number, extra: { nodes?: IWorkflowNode[]; edges?: IWorkflowEdge[] } = {}): IWorkflow {
        const containers: IWorkflowNode[] = [];
        for (let level = 1; level <= depth; level++) {
            containers.push({
                id: `c${level}`,
                nodeType: level % 2 === 0 ? "workflow/logic/while" : "workflow/logic/forEach",
                ...(level > 1 ? { parent: `c${level - 1}` } : {}),
                ...(level % 2 === 0
                    ? { config: { conditions: { "loop.index": { $lt: 2 } } } }
                    : { inputs: { items: "{{context(trigger:data/items)}}" } }),
            });
        }
        return {
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name,
            label: "Nested loops",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                ...containers,
                { id: "leafA", nodeType: "workflow/utility/value", parent: `c${depth}`, inputs: { v: 1 } },
                { id: "leafB", nodeType: "workflow/utility/value", parent: `c${depth}`, inputs: { v: 2 } },
                ...(extra.nodes ?? []),
            ],
            edges: [
                { from: "start", to: "c1" },
                { from: "leafA", to: "leafB" },
                ...(extra.edges ?? []),
            ],
        } as IWorkflow;
    }

    it("accepts loop containers nested up to three levels deep", async () => {
        const app = WorkflowConfigService.getInstance();

        await expect(app.createWorkflow(nestedLoops("nestedtwo", 2), "test")).resolves.toBeDefined();
        // Three levels (forEach > while > forEach), sibling edges inside the
        // innermost body included.
        const created = await app.createWorkflow(nestedLoops("nestedthree", 3), "test");
        expect(created.nodes?.filter(n => n.parent !== undefined).map(n => [n.id, n.parent])).toEqual([
            ["c2", "c1"], ["c3", "c2"], ["leafA", "c3"], ["leafB", "c3"],
        ]);
    });

    it("rejects a fourth nesting level, also for an empty container", async () => {
        const app = WorkflowConfigService.getInstance();

        await expect(app.createWorkflow(nestedLoops("nestedfour", 4), "test"))
            .rejects.toThrow('container "c4" is nested 4 levels deep (c1 > c2 > c3 > c4) — loop containers can be nested at most 3 levels');

        // An empty container at level four would fail at runtime as soon as
        // it iterates — refused at save like a filled one.
        await expect(app.createWorkflow(nestedLoops("emptyfourth", 3, {
            nodes: [{ id: "c4", nodeType: "workflow/logic/forEach", parent: "c3", inputs: { items: "{{context(loop:item)}}" } }],
        }), "test")).rejects.toThrow('container "c4" is nested 4 levels deep');
    });

    it("rejects edges crossing a container boundary at every nesting level", async () => {
        const app = WorkflowConfigService.getInstance();
        const outerSibling: IWorkflowNode = { id: "outerSibling", nodeType: "workflow/utility/value", parent: "c1", inputs: { v: 3 } };

        // Innermost child → a node one level up.
        await expect(app.createWorkflow(nestedLoops("crossup", 3, {
            nodes: [{ id: "midSibling", nodeType: "workflow/utility/value", parent: "c2", inputs: { v: 3 } }],
            edges: [{ from: "leafB", to: "midSibling" }],
        }), "test")).rejects.toThrow('edge "leafB" → "midSibling" crosses a container boundary');

        // Outer body node → a node two levels down.
        await expect(app.createWorkflow(nestedLoops("crossdown", 3, {
            nodes: [outerSibling],
            edges: [{ from: "outerSibling", to: "leafA" }],
        }), "test")).rejects.toThrow('edge "outerSibling" → "leafA" crosses a container boundary');

        // A nested container ↔ its own child.
        await expect(app.createWorkflow(nestedLoops("crossown", 2, {
            edges: [{ from: "c2", to: "leafA" }],
        }), "test")).rejects.toThrow('edge "c2" → "leafA" crosses a container boundary');

        // Siblings of the same nested level stay valid (outerSibling → c2).
        await expect(app.createWorkflow(nestedLoops("siblingedge", 2, {
            nodes: [outerSibling],
            edges: [{ from: "outerSibling", to: "c2" }],
        }), "test")).resolves.toBeDefined();
    });

    it("rejects triggers and comments inside nested containers", async () => {
        const app = WorkflowConfigService.getInstance();

        await expect(app.createWorkflow(nestedLoops("nestedtrigger", 2, {
            nodes: [{ id: "innerTrigger", nodeType: "workflow/trigger/manual", parent: "c2" }],
        }), "test")).rejects.toThrow('trigger node "innerTrigger" cannot be placed inside container "c2"');

        await expect(app.createWorkflow(nestedLoops("nestedcomment", 3, {
            nodes: [{ id: "note", nodeType: "workflow/utility/comment", parent: "c3" }],
        }), "test")).rejects.toThrow('comment node "note" cannot be placed inside container "c3"');
    });

    it("rejects a parent that is not a loop container and a cyclic container chain", async () => {
        const app = WorkflowConfigService.getInstance();
        const base = { _hid: undefined, type: "workflow", bundle: bundle._hid.toString(), label: "Parents" };

        await expect(app.createWorkflow({
            ...base,
            name: "valueparent",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "plain", nodeType: "workflow/utility/value", inputs: { v: 1 } },
                { id: "child", nodeType: "workflow/utility/value", parent: "plain", inputs: { v: 2 } },
            ] as IWorkflowNode[],
            edges: [{ from: "start", to: "plain" }],
        } as IWorkflow, "test")).rejects.toThrow('node "child" is placed inside "plain", which is not a loop container');

        await expect(app.createWorkflow({
            ...base,
            name: "cyclicparents",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "a", nodeType: "workflow/logic/forEach", parent: "b", inputs: { items: "{{context(trigger:data/items)}}" } },
                { id: "b", nodeType: "workflow/logic/forEach", parent: "a", inputs: { items: "{{context(trigger:data/items)}}" } },
            ] as IWorkflowNode[],
            edges: [],
        } as IWorkflow, "test")).rejects.toThrow("forms a cycle");
    });

    it("rejects node types that can only complete by suspending inside containers at any depth", async () => {
        const app = WorkflowConfigService.getInstance();
        // App nodes decide at runtime whether they go async — never refused
        // at save (registered like an installed app's endpoint).
        const probe = new AppNode({
            appHid: "App.000000000000000000000001", appName: "probe", host: "127.0.0.1", port: 9913,
            endpoint: { path: "/plan" },
        });
        if (!NodeTypeService.getInstance().has(probe.meta.id)) { NodeTypeService.getInstance().register(probe); }

        const cases: Array<[string, string, string, number]> = [
            ["askinloop", "ask", "workflow/data/askUser", 2],
            ["delayinloop", "wait", "workflow/utility/delay", 1],
            ["scaninloop", "scan", "workflow/data/scanCode", 3],
            ["infoinloop", "info", "workflow/data/showInformation", 2],
        ];
        for (const [name, id, nodeType, level] of cases) {
            await expect(app.createWorkflow(nestedLoops(name, 3, {
                nodes: [{ id, nodeType, parent: `c${level}` }],
            }), "test")).rejects.toThrow(`node "${id}" cannot be placed inside container "c${level}" — `
                + "it can only complete by suspending the job, and loop bodies never suspend");
        }

        await expect(app.createWorkflow(nestedLoops("appinloop", 2, {
            nodes: [{ id: "plan", nodeType: probe.meta.id, parent: "c2", inputs: { v: 1 } }],
        }), "test")).resolves.toBeDefined();

        // The designer reads the same declaration from the descriptors.
        const descriptors = NodeTypeService.getInstance().getNodeTypeDescriptors();
        const alwaysSuspends = (id: string) => descriptors.find(d => d.id === id)?.alwaysSuspends;
        expect(cases.map(([, , nodeType]) => alwaysSuspends(nodeType))).toEqual([true, true, true, true]);
        expect(alwaysSuspends(probe.meta.id)).toBe(false);
        expect(alwaysSuspends("workflow/utility/value")).toBe(false);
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
