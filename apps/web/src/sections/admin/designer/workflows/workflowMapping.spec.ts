import { describe, it, expect } from "vitest";
import type { Edge, Node } from "reactflow";
import type { IWorkflow } from "herp-types";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import {
    DEFAULT_BRANCH,
    SWITCH_NODE_TYPE_ID,
    WORKFLOW_EDGE_TYPE,
    WORKFLOW_NODE_TYPE,
    branchesOf,
    extractWorkflowMeta,
    fromReactFlow,
    isValidConnection,
    nextNodeId,
    nextNodePosition,
    pruneOrphanedNodeEdges,
    toReactFlow,
    upstreamNodeIds,
} from "./workflowMapping";

// ── Helpers ────────────────────────────────────────────────────────────────

function createDescriptor(overrides: Partial<INodeTypeDescriptor> = {}): INodeTypeDescriptor {
    return {
        id: "workflow/data/fetch",
        group: "data",
        label: "Fetch content",
        branches: [DEFAULT_BRANCH],
        trigger: false,
        freeformInputs: false,
        ...overrides,
    };
}

const triggerDescriptor = createDescriptor({
    id: "workflow/trigger/contentEvent",
    group: "trigger",
    label: "Content event",
    trigger: true,
});

const ifDescriptor = createDescriptor({
    id: "workflow/logic/if",
    group: "logic",
    label: "If",
    branches: ["true", "false"],
    freeformInputs: true,
});

const switchDescriptor = createDescriptor({
    id: SWITCH_NODE_TYPE_ID,
    group: "logic",
    label: "Switch",
    freeformInputs: true,
});

function createNode(
    id: string,
    descriptor: INodeTypeDescriptor,
    overrides: Partial<WorkflowNodeData> = {},
    position: { x: number; y: number } = { x: 0, y: 0 },
): Node<WorkflowNodeData> {
    return {
        id,
        type: WORKFLOW_NODE_TYPE,
        position,
        data: { descriptor, config: {}, inputs: {}, ...overrides },
    };
}

function createEdge(source: string, target: string, branch: string = DEFAULT_BRANCH): Edge {
    return {
        id: `${source}__${branch}__${target}`,
        source,
        sourceHandle: branch,
        target,
        type: WORKFLOW_EDGE_TYPE,
    };
}

function descriptorMap(...descriptors: INodeTypeDescriptor[]): Map<string, INodeTypeDescriptor> {
    return new Map(descriptors.map((d) => [d.id, d]));
}

function createWorkflow(overrides: Partial<IWorkflow> = {}): IWorkflow {
    return {
        _hid: "Workflow.1",
        type: "workflow",
        bundle: "Bundle.1",
        name: "test",
        label: "Test",
        nodes: [],
        edges: [],
        ...overrides,
    };
}

// ── toReactFlow / fromReactFlow ────────────────────────────────────────────

describe("toReactFlow", () => {
    it("maps workflow nodes and edges to ReactFlow shapes", () => {
        const workflow = createWorkflow({
            nodes: [
                { id: "n1", nodeType: triggerDescriptor.id, position: { x: 10, y: 20 }, config: { entity: "Entity.1" } },
                { id: "n2", nodeType: ifDescriptor.id, label: "Check it", inputs: { left: 1 } },
            ],
            edges: [
                { from: "n1", to: "n2" },
                { from: "n2", fromBranch: "true", to: "n1" },
            ],
        });

        const { nodes, edges } = toReactFlow(workflow, descriptorMap(triggerDescriptor, ifDescriptor));

        expect(nodes).toHaveLength(2);
        expect(nodes[0]).toMatchObject({
            id: "n1",
            type: WORKFLOW_NODE_TYPE,
            position: { x: 10, y: 20 },
        });
        expect(nodes[0].data.descriptor).toBe(triggerDescriptor);
        expect(nodes[0].data.config).toEqual({ entity: "Entity.1" });
        expect(nodes[0].data.inputs).toEqual({});
        // missing position falls back to origin; label is carried over
        expect(nodes[1].position).toEqual({ x: 0, y: 0 });
        expect(nodes[1].data.label).toBe("Check it");

        expect(edges).toEqual([
            { id: "n1__default__n2", source: "n1", sourceHandle: "default", target: "n2", type: WORKFLOW_EDGE_TYPE },
            { id: "n2__true__n1", source: "n2", sourceHandle: "true", target: "n1", type: WORKFLOW_EDGE_TYPE },
        ]);
    });

    it("does not crash on unknown node types — flags the node with an error", () => {
        const workflow = createWorkflow({
            nodes: [{ id: "n1", nodeType: "service/gone/away" }],
        });

        const { nodes } = toReactFlow(workflow, descriptorMap());

        expect(nodes).toHaveLength(1);
        expect(nodes[0].data.errors).toEqual(['Unknown node type "service/gone/away"']);
        expect(nodes[0].data.descriptor.id).toBe("service/gone/away");
        expect(nodes[0].data.descriptor.branches).toEqual([DEFAULT_BRANCH]);
    });
});

describe("fromReactFlow", () => {
    it("rounds positions, omits empty config/inputs and default fromBranch", () => {
        const nodes = [
            createNode("n1", triggerDescriptor, { config: { entity: "Entity.1" } }, { x: 10.4, y: 19.6 }),
            createNode("n2", ifDescriptor, {}, { x: 100, y: 100 }),
        ];
        const edges = [createEdge("n1", "n2"), createEdge("n2", "n1", "false")];

        const workflow = fromReactFlow(nodes, edges, { _hid: "Workflow.1", bundle: "Bundle.1", name: "test", label: "Test" });

        expect(workflow.nodes).toEqual([
            { id: "n1", nodeType: triggerDescriptor.id, position: { x: 10, y: 20 }, config: { entity: "Entity.1" } },
            { id: "n2", nodeType: ifDescriptor.id, position: { x: 100, y: 100 } },
        ]);
        expect(workflow.edges).toEqual([
            { from: "n1", to: "n2" },
            { from: "n2", fromBranch: "false", to: "n1" },
        ]);
        // omitted optional meta stays omitted
        expect(workflow).not.toHaveProperty("description");
        expect(workflow).not.toHaveProperty("timeout");
    });

    it("round-trips a workflow through toReactFlow → fromReactFlow", () => {
        const workflow = createWorkflow({
            description: "Round trip",
            debug: true,
            concurrency: { policy: "queue", key: "{{context(trigger:/contentId)}}" },
            timeout: 60,
            runAs: "Content__system__users.1",
            nodes: [
                { id: "n1", nodeType: triggerDescriptor.id, position: { x: 1, y: 2 }, config: { entity: "Entity.1" } },
                { id: "n2", nodeType: ifDescriptor.id, position: { x: 3, y: 4 }, inputs: { left: "{{context(trigger:/x)}}" } },
            ],
            edges: [
                { from: "n1", to: "n2" },
                { from: "n2", fromBranch: "true", to: "n1" },
            ],
        });

        const { nodes, edges } = toReactFlow(workflow, descriptorMap(triggerDescriptor, ifDescriptor));
        const roundTripped = fromReactFlow(nodes, edges, extractWorkflowMeta(workflow));

        expect(roundTripped).toEqual(workflow);
    });
});

describe("extractWorkflowMeta", () => {
    it("picks the workflow-level settings and drops nodes/edges", () => {
        const workflow = createWorkflow({ timeout: 30, nodes: [{ id: "n1", nodeType: "x" }] });
        const meta = extractWorkflowMeta(workflow);
        expect(meta).toEqual({ _hid: "Workflow.1", bundle: "Bundle.1", name: "test", label: "Test", timeout: 30 });
        expect(meta).not.toHaveProperty("nodes");
        expect(meta).not.toHaveProperty("edges");
    });
});

// ── branchesOf ─────────────────────────────────────────────────────────────

describe("branchesOf", () => {
    it("returns the descriptor branches (If: true/false)", () => {
        expect(branchesOf(createNode("n1", ifDescriptor))).toEqual(["true", "false"]);
        expect(branchesOf(createNode("n2", triggerDescriptor))).toEqual([DEFAULT_BRANCH]);
    });

    it("derives switch branches dynamically from config.cases + default", () => {
        const node = createNode("n1", switchDescriptor, {
            config: {
                cases: [
                    { branch: "high", if: {} },
                    { branch: "low" },
                    { branch: "high" }, // duplicate is collapsed
                    { branch: "" },     // empty is ignored
                    "garbage",          // non-object is ignored
                ],
            },
        });
        expect(branchesOf(node)).toEqual(["high", "low", DEFAULT_BRANCH]);
    });

    it("returns only default for a switch without cases", () => {
        expect(branchesOf(createNode("n1", switchDescriptor))).toEqual([DEFAULT_BRANCH]);
    });
});

// ── pruneOrphanedNodeEdges ─────────────────────────────────────────────────

describe("pruneOrphanedNodeEdges", () => {
    const switchCases = (...branches: string[]) => ({
        cases: branches.map((branch) => ({ branch, conditions: {} })),
    });

    it("drops edges on a removed switch case's branch and keeps the rest", () => {
        // Switch had cases high/low; the user removed "low" from the config.
        const node = createNode("s1", switchDescriptor, { config: switchCases("high") });
        const edges = [
            createEdge("s1", "a", "high"),
            createEdge("s1", "b", "low"),
            createEdge("s1", "c", DEFAULT_BRANCH),
            createEdge("x", "s1"), // incoming edge is untouched
        ];

        const pruned = pruneOrphanedNodeEdges(node, edges);

        expect(pruned).toEqual([
            createEdge("s1", "a", "high"),
            createEdge("s1", "c", DEFAULT_BRANCH),
            createEdge("x", "s1"),
        ]);
    });

    it("drops the old branch's edge on a case rename", () => {
        const node = createNode("s1", switchDescriptor, { config: switchCases("renamed") });
        const edges = [createEdge("s1", "a", "old")];

        expect(pruneOrphanedNodeEdges(node, edges)).toEqual([]);
    });

    it("returns the same array instance when nothing is orphaned", () => {
        const node = createNode("s1", switchDescriptor, { config: switchCases("high", "low") });
        const edges = [
            createEdge("s1", "a", "high"),
            createEdge("s1", "b", "low"),
            createEdge("other", "a", "ghost"), // other nodes' edges are never pruned
        ];

        expect(pruneOrphanedNodeEdges(node, edges)).toBe(edges);
    });

    it("respects descriptor branches for non-switch nodes", () => {
        const node = createNode("i1", ifDescriptor);
        const edges = [
            createEdge("i1", "a", "true"),
            createEdge("i1", "b", "maybe"),
        ];

        expect(pruneOrphanedNodeEdges(node, edges)).toEqual([createEdge("i1", "a", "true")]);
    });

    it("treats a missing sourceHandle as the default branch", () => {
        const node = createNode("f1", createDescriptor());
        const edges = [{ id: "f1__x__a", source: "f1", target: "a", type: WORKFLOW_EDGE_TYPE }];

        expect(pruneOrphanedNodeEdges(node, edges)).toBe(edges);
    });
});

// ── isValidConnection ──────────────────────────────────────────────────────

describe("isValidConnection", () => {
    const nodes = [
        createNode("t", triggerDescriptor),
        createNode("a", ifDescriptor),
        createNode("b", createDescriptor({ id: "workflow/data/fetch" })),
        createNode("c", createDescriptor({ id: "workflow/utility/debug" })),
    ];
    const edges = [createEdge("t", "a"), createEdge("a", "b", "true")];

    it("accepts a valid connection", () => {
        expect(isValidConnection({ source: "a", sourceHandle: "false", target: "c" }, nodes, edges))
            .toEqual({ valid: true });
    });

    it("rejects self edges", () => {
        const verdict = isValidConnection({ source: "a", sourceHandle: "true", target: "a" }, nodes, edges);
        expect(verdict.valid).toBe(false);
        expect(verdict.reason).toMatch(/itself/);
    });

    it("rejects connections into trigger nodes", () => {
        const verdict = isValidConnection({ source: "b", sourceHandle: null, target: "t" }, nodes, edges);
        expect(verdict.valid).toBe(false);
        expect(verdict.reason).toMatch(/[Tt]rigger/);
    });

    it("rejects unknown source branches", () => {
        const verdict = isValidConnection({ source: "a", sourceHandle: "maybe", target: "c" }, nodes, edges);
        expect(verdict.valid).toBe(false);
        expect(verdict.reason).toMatch(/branch/);
    });

    it("treats a missing sourceHandle as the default branch", () => {
        // "a" is an If node — it has no "default" branch, only true/false.
        expect(isValidConnection({ source: "a", sourceHandle: null, target: "c" }, nodes, edges).valid).toBe(false);
        // "b" exposes the default branch.
        expect(isValidConnection({ source: "b", sourceHandle: null, target: "c" }, nodes, edges).valid).toBe(true);
    });

    it("rejects duplicate connections (same source + handle + target)", () => {
        const verdict = isValidConnection({ source: "a", sourceHandle: "true", target: "b" }, nodes, edges);
        expect(verdict.valid).toBe(false);
        expect(verdict.reason).toMatch(/exists/);
        // Same node pair on a different branch is fine.
        expect(isValidConnection({ source: "a", sourceHandle: "false", target: "b" }, nodes, edges).valid).toBe(true);
    });

    it("rejects unknown nodes", () => {
        expect(isValidConnection({ source: "ghost", sourceHandle: null, target: "b" }, nodes, edges).valid).toBe(false);
        expect(isValidConnection({ source: null, sourceHandle: null, target: "b" }, nodes, edges).valid).toBe(false);
    });

    it("rejects connections that would create a cycle", () => {
        // t → a → b; connecting b → a closes a 2-node cycle,
        // and a longer chain b → c, c → a closes a 3-node cycle.
        const verdict = isValidConnection({ source: "b", sourceHandle: null, target: "a" }, nodes, edges);
        expect(verdict.valid).toBe(false);
        expect(verdict.reason).toMatch(/cycle/);

        const withChain = [...edges, createEdge("b", "c")];
        expect(isValidConnection({ source: "c", sourceHandle: null, target: "a" }, nodes, withChain).valid).toBe(false);
        // Forward connection stays allowed.
        expect(isValidConnection({ source: "a", sourceHandle: "false", target: "c" }, nodes, withChain).valid).toBe(true);
    });
});

// ── upstreamNodeIds ────────────────────────────────────────────────────────

describe("upstreamNodeIds", () => {
    it("collects transitive predecessors across a diamond", () => {
        //      t
        //     / \
        //    a   b
        //     \ /
        //      c → d
        const edges = [
            createEdge("t", "a"),
            createEdge("t", "b"),
            createEdge("a", "c"),
            createEdge("b", "c"),
            createEdge("c", "d"),
        ];
        expect(upstreamNodeIds("d", edges)).toEqual(new Set(["c", "a", "b", "t"]));
        expect(upstreamNodeIds("c", edges)).toEqual(new Set(["a", "b", "t"]));
        expect(upstreamNodeIds("t", edges)).toEqual(new Set());
        expect(upstreamNodeIds("unknown", edges)).toEqual(new Set());
    });

    it("is cycle-safe and never includes the node itself", () => {
        const edges = [createEdge("a", "b"), createEdge("b", "a")];
        expect(upstreamNodeIds("a", edges)).toEqual(new Set(["b"]));
    });
});

// ── Canvas placement helpers ───────────────────────────────────────────────

describe("nextNodeId", () => {
    it("returns the smallest free n<k> id", () => {
        expect(nextNodeId([])).toBe("n1");
        expect(nextNodeId([{ id: "n1" }, { id: "n2" }])).toBe("n3");
        expect(nextNodeId([{ id: "n2" }, { id: "customId" }])).toBe("n1");
        expect(nextNodeId([{ id: "n1" }, { id: "n3" }])).toBe("n2");
    });
});

describe("nextNodePosition", () => {
    it("places the first node at a fixed origin and later ones right of the right-most", () => {
        expect(nextNodePosition([])).toEqual({ x: 80, y: 120 });
        const nodes = [
            createNode("n1", triggerDescriptor, {}, { x: 80, y: 120 }),
            createNode("n2", ifDescriptor, {}, { x: 340, y: 120 }),
        ];
        expect(nextNodePosition(nodes)).toEqual({ x: 600, y: 120 });
    });

    it("keeps the right-most node's y so chains stay on one line", () => {
        const nodes = [
            createNode("n1", triggerDescriptor, {}, { x: 80, y: 120 }),
            createNode("n2", ifDescriptor, {}, { x: 340, y: 300 }),
        ];
        expect(nextNodePosition(nodes)).toEqual({ x: 600, y: 300 });
    });
});
