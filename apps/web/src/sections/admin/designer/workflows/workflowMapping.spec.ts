import { describe, it, expect } from "vitest";
import type { Edge, Node } from "reactflow";
import type { IWorkflow } from "herp-types";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import {
    DEFAULT_BRANCH,
    GROUP_DEFAULT_HEIGHT,
    GROUP_DEFAULT_WIDTH,
    SWITCH_NODE_TYPE_ID,
    WORKFLOW_EDGE_TYPE,
    WORKFLOW_GROUP_NODE_TYPE,
    WORKFLOW_NODE_TYPE,
    branchesOf,
    extractWorkflowMeta,
    findContainerDrop,
    fromReactFlow,
    isValidConnection,
    nextNodeId,
    nextNodePosition,
    pruneCrossLevelEdges,
    pruneOrphanedNodeEdges,
    PLACEHOLDER_ACTION_ID,
    PLACEHOLDER_TRIGGER_ID,
    WORKFLOW_PLACEHOLDER_NODE_TYPE,
    derivePlaceholders,
    requirementErrors,
    toReactFlow,
    upstreamNodeIds,
    upstreamNodeIdsScoped,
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
        compensable: false,
        container: false,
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

const forEachDescriptor = createDescriptor({
    id: "workflow/logic/forEach",
    group: "logic",
    label: "For each",
    container: true,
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

    it("flags nodes whose requirements the workflow meta does not satisfy", () => {
        const cronDescriptor = createDescriptor({
            id: "workflow/trigger/cron",
            group: "trigger",
            label: "Schedule",
            trigger: true,
            requires: ["workflow.runAs"],
        });
        const nodes = [{ id: "n1", nodeType: cronDescriptor.id }];

        const withoutRunAs = toReactFlow(createWorkflow({ nodes }), descriptorMap(cronDescriptor));
        expect(withoutRunAs.nodes[0].data.errors).toEqual(['Requires workflow setting "runAs"']);

        const withRunAs = toReactFlow(
            createWorkflow({ nodes, runAs: "Content__system__users.1" }),
            descriptorMap(cronDescriptor),
        );
        expect(withRunAs.nodes[0].data.errors).toBeUndefined();
    });
});

describe("requirementErrors", () => {
    it("reports unmet workflow.<key> requirements (undefined/null/empty string)", () => {
        const descriptor = createDescriptor({ requires: ["workflow.runAs"] });
        expect(requirementErrors(descriptor, {})).toEqual(['Requires workflow setting "runAs"']);
        expect(requirementErrors(descriptor, { runAs: "" })).toEqual(['Requires workflow setting "runAs"']);
        expect(requirementErrors(descriptor, { runAs: null as unknown as string })).toEqual(['Requires workflow setting "runAs"']);
    });

    it("is silent when the requirement is met or none are declared", () => {
        const descriptor = createDescriptor({ requires: ["workflow.runAs"] });
        expect(requirementErrors(descriptor, { runAs: "Content__system__users.1" })).toEqual([]);
        expect(requirementErrors(createDescriptor(), {})).toEqual([]);
    });

    it("ignores entries with foreign prefixes", () => {
        const descriptor = createDescriptor({ requires: ["service:mailer", "workflow.runAs"] });
        expect(requirementErrors(descriptor, { runAs: "Content__system__users.1" })).toEqual([]);
        expect(requirementErrors(descriptor, {})).toEqual(['Requires workflow setting "runAs"']);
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
            icon: "account_tree",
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

// ── Loop containers (parent round-trip) ────────────────────────────────────

describe("loop containers", () => {
    it("maps containers to group nodes and children to parented nodes", () => {
        const workflow = createWorkflow({
            nodes: [
                // Child listed BEFORE its container on purpose — the mapping
                // must normalize the order (ReactFlow wants parents first).
                { id: "c1", nodeType: ifDescriptor.id, position: { x: 40, y: 80 }, parent: "f1" },
                { id: "f1", nodeType: forEachDescriptor.id, position: { x: 100, y: 100 } },
                { id: "t1", nodeType: triggerDescriptor.id, position: { x: 0, y: 0 } },
            ],
            edges: [{ from: "t1", to: "f1" }],
        });

        const { nodes } = toReactFlow(workflow, descriptorMap(triggerDescriptor, ifDescriptor, forEachDescriptor));

        const container = nodes.find((n) => n.id === "f1");
        const child = nodes.find((n) => n.id === "c1");
        expect(container?.type).toBe(WORKFLOW_GROUP_NODE_TYPE);
        expect(container?.style).toEqual({ width: GROUP_DEFAULT_WIDTH, height: GROUP_DEFAULT_HEIGHT });
        expect(child?.type).toBe(WORKFLOW_NODE_TYPE);
        expect(child?.parentNode).toBe("f1");
        expect(child?.extent).toBe("parent");
        // parents come before children in the array
        expect(nodes.findIndex((n) => n.id === "f1")).toBeLessThan(nodes.findIndex((n) => n.id === "c1"));
    });

    it("grows the container box to fit persisted children", () => {
        const workflow = createWorkflow({
            nodes: [
                { id: "f1", nodeType: forEachDescriptor.id, position: { x: 0, y: 0 } },
                { id: "c1", nodeType: ifDescriptor.id, position: { x: 500, y: 300 }, parent: "f1" },
            ],
        });
        const { nodes } = toReactFlow(workflow, descriptorMap(ifDescriptor, forEachDescriptor));
        const container = nodes.find((n) => n.id === "f1");
        expect(container?.style).toEqual({ width: 760, height: 440 });
    });

    it("round-trips parent through to/fromReactFlow", () => {
        const workflow = createWorkflow({
            nodes: [
                { id: "f1", nodeType: forEachDescriptor.id, position: { x: 100, y: 100 } },
                { id: "c1", nodeType: ifDescriptor.id, position: { x: 40, y: 80 }, parent: "f1" },
            ],
            edges: [],
        });

        const { nodes, edges } = toReactFlow(workflow, descriptorMap(ifDescriptor, forEachDescriptor));
        const roundTripped = fromReactFlow(nodes, edges, extractWorkflowMeta(workflow));

        expect(roundTripped).toEqual(workflow);
        expect(roundTripped.nodes?.find((n) => n.id === "c1")?.parent).toBe("f1");
        // no ReactFlow internals leak into the config
        expect(roundTripped.nodes?.find((n) => n.id === "f1")).not.toHaveProperty("style");
    });
});

describe("upstreamNodeIdsScoped", () => {
    //  t → f1 (container with children a → b), plus top-level x after f1
    const nodes = [
        createNode("t", triggerDescriptor),
        { ...createNode("f1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
        createNode("x", createDescriptor()),
        { ...createNode("a", createDescriptor({ id: "workflow/data/a" })), parentNode: "f1" },
        { ...createNode("b", createDescriptor({ id: "workflow/data/b" })), parentNode: "f1" },
    ];
    const edges = [createEdge("t", "f1"), createEdge("f1", "x"), createEdge("a", "b")];

    it("children see sibling predecessors plus the container's upstream — not the container", () => {
        expect(upstreamNodeIdsScoped("b", nodes, edges)).toEqual(new Set(["a", "t"]));
        expect(upstreamNodeIdsScoped("a", nodes, edges)).toEqual(new Set(["t"]));
    });

    it("falls back to the plain walk for top-level nodes", () => {
        expect(upstreamNodeIdsScoped("x", nodes, edges)).toEqual(new Set(["f1", "t"]));
        expect(upstreamNodeIdsScoped("x", nodes, edges)).toEqual(upstreamNodeIds("x", edges));
    });
});

describe("findContainerDrop", () => {
    const container = {
        ...createNode("f1", forEachDescriptor, {}, { x: 100, y: 100 }),
        type: WORKFLOW_GROUP_NODE_TYPE,
        style: { width: 480, height: 280 },
    };

    it("detects a drop whose node center lies inside the container box", () => {
        const dragged = { ...createNode("n9", createDescriptor(), {}, { x: 200, y: 160 }), width: 100, height: 40 };
        const drop = findContainerDrop(dragged, [container, dragged]);
        expect(drop).toEqual({ parentId: "f1", position: { x: 100, y: 60 } });
    });

    it("clamps the relative position below the container's label row", () => {
        const dragged = { ...createNode("n9", createDescriptor(), {}, { x: 110, y: 105 }), width: 100, height: 40 };
        const drop = findContainerDrop(dragged, [container, dragged]);
        expect(drop).toEqual({ parentId: "f1", position: { x: 16, y: 48 } });
    });

    it("ignores drops outside, containers, triggers and already-parented nodes", () => {
        const outside = { ...createNode("n9", createDescriptor(), {}, { x: 700, y: 700 }), width: 100, height: 40 };
        expect(findContainerDrop(outside, [container, outside])).toBeUndefined();

        const otherContainer = { ...createNode("f2", forEachDescriptor, {}, { x: 200, y: 160 }), width: 100, height: 40 };
        expect(findContainerDrop(otherContainer, [container, otherContainer])).toBeUndefined();

        const trigger = { ...createNode("t9", triggerDescriptor, {}, { x: 200, y: 160 }), width: 100, height: 40 };
        expect(findContainerDrop(trigger, [container, trigger])).toBeUndefined();

        const child = { ...createNode("c9", createDescriptor(), {}, { x: 20, y: 60 }), parentNode: "f1", width: 100, height: 40 };
        expect(findContainerDrop(child, [container, child])).toBeUndefined();
    });
});

describe("pruneCrossLevelEdges", () => {
    it("drops edges whose ends live on different parent levels", () => {
        const nodes = [
            createNode("t", triggerDescriptor),
            { ...createNode("f1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
            { ...createNode("a", createDescriptor({ id: "workflow/data/a" })), parentNode: "f1" },
            { ...createNode("b", createDescriptor({ id: "workflow/data/b" })), parentNode: "f1" },
        ];
        const edges = [
            createEdge("t", "f1"),   // top-level ↔ top-level: kept
            createEdge("a", "b"),    // sibling ↔ sibling: kept
            createEdge("t", "a"),    // top-level → child: pruned
            createEdge("a", "f1"),   // child → its container: pruned
        ];
        expect(pruneCrossLevelEdges(nodes, edges)).toEqual([
            createEdge("t", "f1"),
            createEdge("a", "b"),
        ]);
    });

    it("returns the same array instance when nothing crosses", () => {
        const nodes = [createNode("t", triggerDescriptor), createNode("x", createDescriptor())];
        const edges = [createEdge("t", "x")];
        expect(pruneCrossLevelEdges(nodes, edges)).toBe(edges);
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

    it("rejects connections crossing a loop container boundary", () => {
        const withContainer = [
            ...nodes,
            { ...createNode("f1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
            { ...createNode("in1", createDescriptor({ id: "workflow/data/in1" })), parentNode: "f1" },
            { ...createNode("in2", createDescriptor({ id: "workflow/data/in2" })), parentNode: "f1" },
        ];

        // top-level → child and child → container are both cross-level
        const crossIn = isValidConnection({ source: "b", sourceHandle: null, target: "in1" }, withContainer, edges);
        expect(crossIn.valid).toBe(false);
        expect(crossIn.reason).toMatch(/container/);
        const childToContainer = isValidConnection({ source: "in1", sourceHandle: null, target: "f1" }, withContainer, edges);
        expect(childToContainer.valid).toBe(false);

        // sibling ↔ sibling and top-level ↔ container stay allowed
        expect(isValidConnection({ source: "in1", sourceHandle: null, target: "in2" }, withContainer, edges).valid).toBe(true);
        expect(isValidConnection({ source: "b", sourceHandle: null, target: "f1" }, withContainer, edges).valid).toBe(true);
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

describe("derivePlaceholders", () => {
    it("hints trigger AND action on an empty canvas, connected with a dashed edge", () => {
        const { nodes, edges } = derivePlaceholders([]);
        expect(nodes.map((n) => n.id)).toEqual([PLACEHOLDER_TRIGGER_ID, PLACEHOLDER_ACTION_ID]);
        expect(nodes.every((n) => n.type === WORKFLOW_PLACEHOLDER_NODE_TYPE)).toBe(true);
        expect(edges).toHaveLength(1);
        expect(edges[0].source).toBe(PLACEHOLDER_TRIGGER_ID);
        expect(edges[0].sourceHandle).toBeUndefined();
        expect(edges[0].target).toBe(PLACEHOLDER_ACTION_ID);
    });

    it("placeholders are inert (but selectable — ReactFlow drops pointer events otherwise)", () => {
        const { nodes, edges } = derivePlaceholders([]);
        for (const node of nodes) {
            expect(node.draggable).toBe(false);
            expect(node.selectable).toBe(true);
            expect(node.connectable).toBe(false);
            expect(node.deletable).toBe(false);
        }
        expect(edges[0].deletable).toBe(false);
        expect(edges[0].style?.pointerEvents).toBe("none");
    });

    it("with only a trigger, hints the action right of it, wired from the trigger's first branch", () => {
        const trigger = createNode("n1", triggerDescriptor, {}, { x: 40, y: 80 });
        const { nodes, edges } = derivePlaceholders([trigger]);
        expect(nodes.map((n) => n.id)).toEqual([PLACEHOLDER_ACTION_ID]);
        expect(nodes[0].position.x).toBeGreaterThan(trigger.position.x);
        expect(nodes[0].position.y).toBe(trigger.position.y);
        expect(edges).toHaveLength(1);
        expect(edges[0].source).toBe("n1");
        expect(edges[0].sourceHandle).toBe(DEFAULT_BRANCH);
    });

    it("with only actions, hints just the trigger without an edge", () => {
        const action = createNode("n1", ifDescriptor, {}, { x: 300, y: 80 });
        const { nodes, edges } = derivePlaceholders([action]);
        expect(nodes.map((n) => n.id)).toEqual([PLACEHOLDER_TRIGGER_ID]);
        expect(edges).toHaveLength(0);
    });

    it("shows nothing once a trigger and an action exist", () => {
        const graph = [
            createNode("n1", triggerDescriptor),
            createNode("n2", ifDescriptor, {}, { x: 300, y: 0 }),
        ];
        expect(derivePlaceholders(graph)).toEqual({ nodes: [], edges: [] });
    });
});
