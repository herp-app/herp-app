import type { IWorkflowNode, IWorkflowEdge, WorkflowConcurrencyPolicy, WorkflowPriority } from "herp-types";
import { isHidOfType } from "herp-types";
import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import type { IWorkflow } from "./Workflow.js";
import Workflow from "./Workflow.js";
import WorkflowSchema from "./WorkflowSchema.js";

/**
 * @file Tests of WorkflowSchema. They build full and minimal workflow configs, refuse broken nodes,
 * edges, policies and priorities, and keep edge branches right when edges are reordered. A workflow of a bundle
 * names the feature it belongs to in the key `feature`: the one check of the key
 * (test/configTypes/featureKeyField.ts) holds the schema to all it owes the key.
 */


describe("WorkflowSchema Tests", () => {

    const test = new TestSetup();
    let schema: WorkflowSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new WorkflowSchema();
    });

    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });
    afterAll(async () => { await test.afterAll(); });

    const validWorkflow = (): IWorkflow => ({
        _hid: undefined,
        type: "workflow",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "stockbooking",
        label: "Stock booking",
        description: "Book stock for an article via button trigger",
        debug: true,
        concurrency: { policy: "cancelRunning", key: "{{context(trigger.content._hid)}}" },
        timeout: 3600,
        runAs: "Content__system__users.60225da27a5b7d4bff0bf776",
        nodes: [
            {
                id: "trigger",
                nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6",
                position: { x: 0, y: 0 },
                config: { entity: "Entity.60225caf44a0b4492923d4f3" },
            },
            {
                id: "debugOut",
                nodeType: "NodeTypeMeta.60bebe3cbe2e9d6da93ce844",
                label: "Log it",
                inputs: { message: "{{context(nodes.trigger.content)}}" },
            },
        ],
        edges: [
            { from: "trigger", to: "debugOut" },
            { from: "trigger", fromBranch: "default", to: "debugOut" },
        ],
    } as IWorkflow);

    it("builds a full workflow config", () => {
        const workflow = schema.build(validWorkflow());

        expect(workflow).toBeInstanceOf(Workflow);
        expect(workflow.name).toBe("stockbooking");
        expect(workflow.label).toBe("Stock booking");
        expect(workflow.debug).toBe(true);
        expect(workflow.concurrency).toEqual({ policy: "cancelRunning", key: "{{context(trigger.content._hid)}}" });
        expect(workflow.timeout).toBe(3600);
        expect(workflow.runAs).toBe("Content__system__users.60225da27a5b7d4bff0bf776");
        expect(workflow.nodes).toHaveLength(2);
        expect(workflow.nodes[0].config).toEqual({ entity: "Entity.60225caf44a0b4492923d4f3" });
        expect(workflow.nodes[1].inputs).toEqual({ message: "{{context(nodes.trigger.content)}}" });
        expect(workflow.edges).toHaveLength(2);
        expect(isHidOfType(String(workflow._hid), "Workflow")).toBe(true);
    });

    it("builds a minimal workflow config (all optionals absent)", () => {
        const workflow = schema.build({
            _hid: undefined,
            type: "workflow",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "empty",
            label: "Empty",
        } as IWorkflow);

        expect(workflow.debug).toBe(false);
        expect(workflow.concurrency).toBeUndefined();
        expect(workflow.nodes).toEqual([]);
        expect(workflow.edges).toEqual([]);
    });

    it("rejects an unknown concurrency policy", () => {
        const data = validWorkflow();
        data.concurrency!.policy = "sequentialish" as WorkflowConcurrencyPolicy;
        expect(() => schema.build(data)).toThrow();
    });

    it("builds the coalesce policy and the background priority, and the normal priority without one", () => {
        const workflow = schema.build({ ...validWorkflow(), concurrency: { policy: "coalesce", key: "{{context(trigger:data/article)}}" }, priority: "background" });
        expect(workflow.concurrency).toEqual({ policy: "coalesce", key: "{{context(trigger:data/article)}}" });
        expect(workflow.priority).toBe("background");
        expect(schema.build(validWorkflow()).priority).toBe("normal");
    });

    it("rejects an unknown priority", () => {
        expect(() => schema.build({ ...validWorkflow(), priority: "urgent" as WorkflowPriority })).toThrow();
    });

    it("rejects a node without an id", () => {
        const data = validWorkflow();
        delete (data.nodes![0] as Partial<IWorkflowNode>).id;
        expect(() => schema.build(data)).toThrow();
    });

    it("rejects an edge without a target", () => {
        const data = validWorkflow();
        delete (data.edges![0] as Partial<IWorkflowEdge>).to;
        expect(() => schema.build(data)).toThrow();
    });

    // Regression: the designer sends the whole graph and omits fromBranch on
    // default-branch edges and config/inputs on plain nodes. An update must
    // treat both arrays as authoritative — the default multiple-field
    // index-pairing grafted the previous edge's fromBranch (and the previous
    // node's config) onto whatever item moved to that position.
    it("updating with reordered edges must not inherit fromBranch by index", () => {
        const before = validWorkflow();
        before.edges = [
            { from: "trigger", fromBranch: "true", to: "debugOut" },
            { from: "trigger", fromBranch: "false", to: "debugOut" },
        ];
        const previous = schema.build(before).values as IWorkflow;

        const update = validWorkflow();
        update.nodes = [
            { id: "trigger", nodeType: "NodeTypeMeta.60bd8989fbb09614608860b6" },
            { id: "debugOut", nodeType: "NodeTypeMeta.60bebe3cbe2e9d6da93ce844" },
        ];
        update.edges = [
            { from: "debugOut", to: "trigger" },
            { from: "trigger", to: "debugOut" },
        ];
        const updated = schema.build(update, previous as never).values as IWorkflow;

        expect(updated.edges).toEqual([
            { from: "debugOut", to: "trigger" },
            { from: "trigger", to: "debugOut" },
        ]);
        expect(updated.nodes![0].config).toBeUndefined();
        expect(updated.nodes![1].inputs).toBeUndefined();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(schema, minimalDocumentOf("workflow"));
    });
});
