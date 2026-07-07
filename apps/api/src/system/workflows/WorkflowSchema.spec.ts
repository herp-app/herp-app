import type { IWorkflowNode, IWorkflowEdge, WorkflowConcurrencyPolicy } from "herp-types";
import TestSetup from "../../../test/TestSetup.js";
import type { IWorkflow } from "./Workflow.js";
import Workflow from "./Workflow.js";
import WorkflowSchema from "./WorkflowSchema.js";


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
        expect(String(workflow._hid)).toMatch(/^Workflow\./);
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
});
