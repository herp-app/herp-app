import { describe, it, expect } from "vitest";
import type { Edge, Node } from "reactflow";
import type { IField, ISchema, IWorkflow } from "herp-types";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import {
    DEFAULT_BRANCH,
    GROUP_DEFAULT_HEIGHT,
    GROUP_DEFAULT_WIDTH,
    WORKFLOW_COMMENT_NODE_TYPE,
    WORKFLOW_EDGE_TYPE,
    WORKFLOW_GROUP_NODE_TYPE,
    WORKFLOW_NODE_TYPE,
    branchesOf,
    extractWorkflowMeta,
    resolveContainerDrop,
    fromReactFlow,
    initialNodeConfig,
    isValidConnection,
    nextNodeId,
    nextNodePosition,
    pruneCrossLevelEdges,
    pruneOrphanedNodeEdges,
    PLACEHOLDER_ACTION_ID,
    PLACEHOLDER_TRIGGER_ID,
    PLACEHOLDER_LOOP_ADD_PREFIX,
    PLACEHOLDER_LOOP_START_PREFIX,
    WORKFLOW_PLACEHOLDER_NODE_TYPE,
    derivePlaceholders,
    requirementErrors,
    toReactFlow,
    upstreamNodeIds,
    upstreamNodeIdsScoped,
    upstreamNodesByDistance,
    upstreamVariablesKeys,
    withoutExpressionValues,
    parseSingleContextExpression,
    fieldAtContextPath,
    elementFieldOf,
    nodeSummaryLines,
} from "./workflowMapping";
import {
    conditionFieldOptions,
    nodeOutputFields,
    nodePublishedOutputFields,
    nodePublishedOutputKeys,
    triggerOutputFields,
} from "./nodeOutputSchemas";
import { nodeTypeBehavior } from "./nodeTypeBehaviors";

/**
 * @file Unit tests of the pure workflow designer mapping: canvas <-> config conversion, branch
 * and connection rules, placement helpers (incl. the new-node config preset), validation, the
 * upstream/output field helpers (incl. the Scan trigger's typed `trigger.data`) and the task
 * nodes' behavior entries (Ask user, Show information, Scan code, Capture photo, Scan document,
 * Scan trigger payload form); single-level loop containers (unclamped children, drop into / out of
 * a container). Nested loops are covered in workflowNesting.spec.
 */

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
});

const switchDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.switch,
    group: "logic",
    label: "Switch",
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
            nodes: [{ id: "n1", nodeType: "app/gone/away" }],
        });

        const { nodes } = toReactFlow(workflow, descriptorMap());

        expect(nodes).toHaveLength(1);
        expect(nodes[0].data.errors).toEqual(['Unknown node type "app/gone/away"']);
        expect(nodes[0].data.descriptor.id).toBe("app/gone/away");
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
        const descriptor = createDescriptor({ requires: ["app:mailer", "workflow.runAs"] });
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
            cancellable: true,
            concurrency: { policy: "coalesce", key: "{{context(trigger:/contentId)}}" },
            priority: "background",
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
        // Not clamped: a child dragged out of its loop is reparented on drop
        // (resolveContainerDrop) instead of being trapped by extent:'parent'.
        expect(child?.extent).toBeUndefined();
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

        // Containers additionally persist their canvas size (resizable).
        expect(roundTripped).toEqual({
            ...workflow,
            nodes: workflow.nodes?.map((n) => (n.id === "f1" ? { ...n, width: 480, height: 280 } : n)),
        });
        expect(roundTripped.nodes?.find((n) => n.id === "c1")?.parent).toBe("f1");
        // no ReactFlow internals leak into the config
        expect(roundTripped.nodes?.find((n) => n.id === "f1")).not.toHaveProperty("style");
    });
});

describe("comment nodes (decorative)", () => {
    const commentDescriptor = createDescriptor({
        id: "workflow/utility/comment",
        group: "utility",
        label: "Comment",
        branches: [],
        decorative: true,
    });

    it("maps to the comment node type with zIndex -1 and persisted size", () => {
        const workflow = createWorkflow({
            nodes: [{ id: "c1", nodeType: commentDescriptor.id, label: "Docs", width: 500, height: 300, position: { x: 5, y: 6 } }],
        });
        const { nodes } = toReactFlow(workflow, descriptorMap(commentDescriptor));
        expect(nodes[0].type).toBe(WORKFLOW_COMMENT_NODE_TYPE);
        // Below the +1000 selection elevation — even a selected box stays
        // behind unselected nodes.
        expect(nodes[0].zIndex).toBe(-1001);
        expect(nodes[0].style).toEqual({ width: 500, height: 300 });

        // Round trip: the (resized) canvas size persists.
        nodes[0].style = { width: 640, height: 420 };
        const saved = fromReactFlow(nodes, [], { _hid: "Workflow.1", bundle: "Bundle.1", name: "t", label: "T" });
        expect(saved.nodes?.[0]).toMatchObject({ width: 640, height: 420 });
    });

    it("takes no connections in either direction", () => {
        const nodes = [
            createNode("t", triggerDescriptor),
            { ...createNode("c1", commentDescriptor), type: WORKFLOW_COMMENT_NODE_TYPE },
            createNode("a", createDescriptor()),
        ];
        expect(isValidConnection({ source: "t", target: "c1", sourceHandle: null }, nodes, []).valid).toBe(false);
        expect(isValidConnection({ source: "c1", target: "a", sourceHandle: null }, nodes, []).valid).toBe(false);
    });

    it("is never captured by a container drop", () => {
        const container = { ...createNode("f1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE };
        const comment = {
            ...createNode("c1", commentDescriptor, {}, { x: 10, y: 60 }),
            type: WORKFLOW_COMMENT_NODE_TYPE,
            width: 100, height: 60,
        };
        expect(resolveContainerDrop(comment, [container, comment])).toEqual({ kind: "stay", position: { x: 10, y: 60 } });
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

describe("upstreamNodesByDistance", () => {
    it("orders predecessors nearest-first (backward BFS)", () => {
        //  t → a → b → d, plus t → c → d: direct predecessors of d first.
        const nodes = ["t", "a", "b", "c", "d"].map((id) => createNode(id, createDescriptor()));
        const edges = [
            createEdge("t", "a"), createEdge("a", "b"), createEdge("b", "d"),
            createEdge("t", "c"), createEdge("c", "d"),
        ];
        expect(upstreamNodesByDistance("d", nodes, edges)).toEqual(["b", "c", "a", "t"]);
        expect(upstreamNodesByDistance("b", nodes, edges)).toEqual(["a", "t"]);
    });

    it("keeps loop children nearest-first: siblings before the container's upstream", () => {
        const nodes = [
            createNode("t", triggerDescriptor),
            { ...createNode("f1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
            { ...createNode("a", createDescriptor({ id: "workflow/data/a" })), parentNode: "f1" },
            { ...createNode("b", createDescriptor({ id: "workflow/data/b" })), parentNode: "f1" },
        ];
        const edges = [createEdge("t", "f1"), createEdge("a", "b")];
        expect(upstreamNodesByDistance("b", nodes, edges)).toEqual(["a", "t"]);
    });
});

describe("resolveContainerDrop", () => {
    const container = {
        ...createNode("f1", forEachDescriptor, {}, { x: 100, y: 100 }),
        type: WORKFLOW_GROUP_NODE_TYPE,
        style: { width: 480, height: 280 },
    };

    it("detects a drop whose node center lies inside the container box", () => {
        const dragged = { ...createNode("n9", createDescriptor(), {}, { x: 200, y: 160 }), width: 100, height: 40 };
        const drop = resolveContainerDrop(dragged, [container, dragged]);
        expect(drop).toEqual({ kind: "move", parentId: "f1", position: { x: 100, y: 60 } });
    });

    it("clamps the relative position below the container's label row", () => {
        const dragged = { ...createNode("n9", createDescriptor(), {}, { x: 110, y: 105 }), width: 100, height: 40 };
        const drop = resolveContainerDrop(dragged, [container, dragged]);
        expect(drop).toEqual({ kind: "move", parentId: "f1", position: { x: 16, y: 48 } });
    });

    it("keeps top-level drops outside every container on the top level", () => {
        const outside = { ...createNode("n9", createDescriptor(), {}, { x: 700, y: 700 }), width: 100, height: 40 };
        expect(resolveContainerDrop(outside, [container, outside])).toEqual({ kind: "stay", position: { x: 700, y: 700 } });
    });

    it("moves a child dragged out of its container back to the top level", () => {
        const child = {
            ...createNode("c9", createDescriptor(), {}, { x: 600, y: 20 }),
            parentNode: "f1",
            positionAbsolute: { x: 700, y: 120 },
            width: 100,
            height: 40,
        };
        expect(resolveContainerDrop(child, [container, child])).toEqual({ kind: "move", parentId: undefined, position: { x: 700, y: 120 } });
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

    it("derives ask-user branches from the custom buttons (submit key = default)", () => {
        const askDescriptor = createDescriptor({ id: "workflow/data/askUser", label: "Ask user" });
        const node = createNode("n1", askDescriptor, {
            config: { buttons: [
                { key: "submit", label: "Save" },
                { key: "btn1", label: "Decline", submit: false },
                { key: "btn2", label: "Later" },
            ] },
        });
        expect(branchesOf(node)).toEqual([DEFAULT_BRANCH, "btn1", "btn2"]);
        // Without custom buttons only the default branch remains.
        expect(branchesOf(createNode("n2", askDescriptor))).toEqual([DEFAULT_BRANCH]);
    });

    it("derives show-information branches from its custom acknowledge buttons", () => {
        const showDescriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.showInformation, label: "Show information" });
        const node = createNode("n1", showDescriptor, {
            config: { buttons: [
                { key: "submit", label: "OK" },
                { key: "btn1", label: "Later" },
            ] },
        });
        expect(branchesOf(node)).toEqual([DEFAULT_BRANCH, "btn1"]);
        expect(branchesOf(createNode("n2", showDescriptor))).toEqual([DEFAULT_BRANCH]);
    });

    it("derives scan-code branches from its custom buttons (e.g. \"No code\")", () => {
        const scanDescriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.scanCode, label: "Scan code" });
        const node = createNode("n1", scanDescriptor, {
            config: { formats: ["qr"], buttons: [
                { key: "submit", label: "Use code" },
                { key: "btn1", label: "No code", submit: false },
            ] },
        });
        expect(branchesOf(node)).toEqual([DEFAULT_BRANCH, "btn1"]);
        expect(branchesOf(createNode("n2", scanDescriptor))).toEqual([DEFAULT_BRANCH]);
    });

    it("derives capture-photo branches from its custom buttons (e.g. \"No damage\")", () => {
        const photoDescriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.capturePhoto, label: "Capture photo" });
        const node = createNode("n1", photoDescriptor, {
            config: { minFiles: 1, buttons: [
                { key: "submit", label: "Done" },
                { key: "btn1", label: "No damage", submit: false },
            ] },
        });
        expect(branchesOf(node)).toEqual([DEFAULT_BRANCH, "btn1"]);
        expect(branchesOf(createNode("n2", photoDescriptor))).toEqual([DEFAULT_BRANCH]);
    });

    it("derives scan-document branches from its custom buttons (e.g. \"No paper\")", () => {
        const scanDescriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.scanDocument, label: "Scan document" });
        const node = createNode("n1", scanDescriptor, {
            config: { buttons: [{ key: "submit", label: "Done" }, { key: "btn1", label: "No paper", submit: false }] },
        });
        expect(branchesOf(node)).toEqual([DEFAULT_BRANCH, "btn1"]);
    });

    it("a descriptor explicitly declaring NO branches gets no handles (End node)", () => {
        const endDescriptor = createDescriptor({ id: "workflow/utility/end", label: "End", branches: [] });
        expect(branchesOf(createNode("n1", endDescriptor))).toEqual([]);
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

    it("gives every container a loop-start chip wired to its root children", () => {
        const group = createNode("f1", forEachDescriptor, {}, { x: 100, y: 100 });
        group.type = WORKFLOW_GROUP_NODE_TYPE;
        const childA = { ...createNode("a", ifDescriptor, {}, { x: 40, y: 80 }), parentNode: "f1" };
        const childB = { ...createNode("b", ifDescriptor, {}, { x: 260, y: 80 }), parentNode: "f1" };
        const trigger = createNode("t", triggerDescriptor);
        const { nodes, edges } = derivePlaceholders([trigger, group, childA, childB], [createEdge("a", "b")]);

        const startId = `${PLACEHOLDER_LOOP_START_PREFIX}f1`;
        const start = nodes.find((n) => n.id === startId);
        expect(start?.parentNode).toBe("f1");
        expect(start?.data.kind).toBe("loopStart");
        // Only the root child (a) gets a dashed start edge — b has an
        // incoming sibling edge. No add hint while children exist.
        expect(edges.filter((e) => e.source === startId).map((e) => e.target)).toEqual(["a"]);
        expect(nodes.some((n) => n.id.startsWith(PLACEHOLDER_LOOP_ADD_PREFIX))).toBe(false);
    });

    it("adds a clickable add-node hint inside an EMPTY container", () => {
        const group = createNode("f1", forEachDescriptor, {}, { x: 100, y: 100 });
        group.type = WORKFLOW_GROUP_NODE_TYPE;
        const trigger = createNode("t", triggerDescriptor);
        const { nodes, edges } = derivePlaceholders([trigger, group], []);

        const addId = `${PLACEHOLDER_LOOP_ADD_PREFIX}f1`;
        const add = nodes.find((n) => n.id === addId);
        expect(add?.parentNode).toBe("f1");
        expect(add?.data.kind).toBe("loopAdd");
        expect(add?.data.containerId).toBe("f1");
        expect(edges.some((e) => e.source === `${PLACEHOLDER_LOOP_START_PREFIX}f1` && e.target === addId)).toBe(true);
    });

    it("shows nothing once a trigger and an action exist", () => {
        const graph = [
            createNode("n1", triggerDescriptor),
            createNode("n2", ifDescriptor, {}, { x: 300, y: 0 }),
        ];
        expect(derivePlaceholders(graph)).toEqual({ nodes: [], edges: [] });
    });
});

// ── Condition field-path options ───────────────────────────────────────────

function schemaField(name: string, fieldType: string = "unknown"): IField {
    return {
        _hid: `spec.${name}`,
        type: "field",
        bundle: "Bundle.1",
        fieldType,
        name,
        label: name,
    };
}

describe("nodePublishedOutputKeys", () => {
    it("prefers the declared output schema over freeform input mirroring", () => {
        const declared = createNode("n1", createDescriptor({
            freeformInputs: true,
            outputSchema: { content: schemaField("content") },
        }), { inputs: { ignored: 1 } });
        expect(nodePublishedOutputKeys(declared)).toEqual(["content"]);
    });

    it("mirrors input keys for freeform nodes without an output schema, else nothing", () => {
        const freeform = createNode("n1", createDescriptor({ freeformInputs: true }), { inputs: { a: 1, b: 2 } });
        expect(nodePublishedOutputKeys(freeform)).toEqual(["a", "b"]);
        const fixed = createNode("n2", createDescriptor(), { inputs: { a: 1 } });
        expect(nodePublishedOutputKeys(fixed)).toEqual([]);
    });
});

describe("nodePublishedOutputFields", () => {
    it("pairs declared output keys with their fieldTypes", () => {
        const declared = createNode("n1", createDescriptor({
            outputSchema: { total: schemaField("total", "number"), content: schemaField("content") },
        }));
        expect(nodePublishedOutputFields(declared)).toEqual([
            { key: "total", fieldType: "number" },
            { key: "content", fieldType: "unknown" },
        ]);
    });

    it("mirrors freeform input keys UNTYPED (their value shape is authored)", () => {
        const freeform = createNode("n1", createDescriptor({ freeformInputs: true }), { inputs: { a: 1 } });
        expect(nodePublishedOutputFields(freeform)).toEqual([{ key: "a" }]);
    });
});

describe("conditionFieldOptions", () => {
    const manualTrigger = createDescriptor({
        id: "workflow/trigger/manual",
        group: "trigger",
        label: "Manual",
        trigger: true,
        outputSchema: { data: schemaField("data"), actor: schemaField("actor", "string") },
    });
    const fetchDescriptor = createDescriptor({
        outputSchema: { content: schemaField("content"), length: schemaField("length", "number") },
    });
    const valueDescriptor = createDescriptor({
        id: "workflow/utility/value",
        group: "utility",
        label: "Value",
        freeformInputs: true,
    });
    const variablesDescriptor = createDescriptor({
        id: WORKFLOW_NODE_TYPES.variables,
        group: "utility",
        label: "Variables",
        freeformInputs: true,
    });
    const whileDescriptor = createDescriptor({
        id: WORKFLOW_NODE_TYPES.while,
        group: "logic",
        label: "While",
        container: true,
    });

    /** trigger → fetch1 → vars1 → if1 → down1 (down1 on the true branch). */
    function linearGraph(): { nodes: Node<WorkflowNodeData>[]; edges: Edge[] } {
        return {
            nodes: [
                createNode("t1", manualTrigger),
                createNode("fetch1", fetchDescriptor),
                createNode("vars1", variablesDescriptor, { inputs: { counter: 0 } }),
                createNode("if1", ifDescriptor),
                createNode("down1", valueDescriptor, { inputs: { out: "x" } }),
            ],
            edges: [
                createEdge("t1", "fetch1"),
                createEdge("fetch1", "vars1"),
                createEdge("vars1", "if1"),
                createEdge("if1", "down1", "true"),
            ],
        };
    }

    it("offers trigger paths from the trigger node's output schema", () => {
        const { nodes, edges } = linearGraph();
        const options = conditionFieldOptions("if1", nodes, edges);
        const triggerOptions = options.filter((o) => o.group === "trigger");
        expect(triggerOptions.map((o) => o.path)).toEqual(["trigger.data", "trigger.actor"]);
        // Labels show exactly the key that gets saved.
        expect(triggerOptions[0].label).toBe("trigger.data");
    });

    it("offers nodes.<id> paths for UPSTREAM nodes only", () => {
        const { nodes, edges } = linearGraph();
        const paths = conditionFieldOptions("if1", nodes, edges).map((o) => o.path);
        expect(paths).toContain("nodes.fetch1.content");
        // The trigger node also publishes its outputs under nodes.<id>.
        expect(paths).toContain("nodes.t1.data");
        // Downstream nodes and the node itself are not readable.
        expect(paths.some((p) => p.startsWith("nodes.down1."))).toBe(false);
        expect(paths.some((p) => p.startsWith("nodes.if1."))).toBe(false);
    });

    it("mirrors freeform input keys as nodes.<id> paths (no declared output schema)", () => {
        const { nodes, edges } = linearGraph();
        const paths = conditionFieldOptions("if1", nodes, edges).map((o) => o.path);
        expect(paths).toContain("nodes.vars1.counter");
    });

    it("offers vars keys of upstream Variables nodes only", () => {
        const { nodes, edges } = linearGraph();
        expect(conditionFieldOptions("if1", nodes, edges).map((o) => o.path)).toContain("vars.counter");
        // fetch1 sits BEFORE the Variables node — no vars options there.
        const before = conditionFieldOptions("fetch1", nodes, edges).filter((o) => o.group === "vars");
        expect(before).toEqual([]);
    });

    it("always offers the static workflow meta paths", () => {
        const { nodes, edges } = linearGraph();
        const workflowPaths = conditionFieldOptions("if1", nodes, edges)
            .filter((o) => o.group === "workflow").map((o) => o.path);
        expect(workflowPaths).toEqual(["workflow.name", "workflow.label", "workflow.hid", "workflow.startedAt"]);
    });

    it("carries declared fieldTypes on schema-backed options, none elsewhere", () => {
        const { nodes, edges } = linearGraph();
        const options = conditionFieldOptions("if1", nodes, edges);
        const byPath = new Map(options.map((o) => [o.path, o.fieldType]));
        // Declared output schema types are carried verbatim ('unknown' included).
        expect(byPath.get("trigger.actor")).toBe("string");
        expect(byPath.get("trigger.data")).toBe("unknown");
        expect(byPath.get("nodes.fetch1.length")).toBe("number");
        expect(byPath.get("nodes.fetch1.content")).toBe("unknown");
        // Freeform-mirrored input keys, vars and currentUser have no declared
        // type; the static workflow meta is string-typed.
        expect(byPath.get("nodes.vars1.counter")).toBeUndefined();
        expect(byPath.get("vars.counter")).toBeUndefined();
        expect(byPath.get("currentUser.email")).toBeUndefined();
        expect(byPath.get("workflow.name")).toBe("string");
    });

    it("offers loop paths only inside containers — item only under a forEach", () => {
        const nodes: Node<WorkflowNodeData>[] = [
            createNode("t1", manualTrigger),
            { ...createNode("each1", forEachDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
            { ...createNode("w1", whileDescriptor), type: WORKFLOW_GROUP_NODE_TYPE },
            { ...createNode("cEach", ifDescriptor), parentNode: "each1" },
            { ...createNode("cWhile", ifDescriptor), parentNode: "w1" },
        ];
        const edges: Edge[] = [createEdge("t1", "each1"), createEdge("t1", "w1")];

        expect(forEachDescriptor.id).toBe(WORKFLOW_NODE_TYPES.forEach);
        const inForEach = conditionFieldOptions("cEach", nodes, edges).filter((o) => o.group === "loop");
        expect(inForEach.map((o) => o.path)).toEqual(["loop.item", "loop.index"]);
        // The runtime index is a number; the item's shape is collection-defined.
        expect(inForEach.find((o) => o.path === "loop.index")?.fieldType).toBe("number");
        expect(inForEach.find((o) => o.path === "loop.item")?.fieldType).toBeUndefined();

        const inWhile = conditionFieldOptions("cWhile", nodes, edges).filter((o) => o.group === "loop");
        expect(inWhile.map((o) => o.path)).toEqual(["loop.index"]);

        const topLevel = conditionFieldOptions("each1", nodes, edges).filter((o) => o.group === "loop");
        expect(topLevel).toEqual([]);
    });

    it("offers currentUser as a group with the free-subpath base entry", () => {
        const { nodes, edges } = linearGraph();
        const userPaths = conditionFieldOptions("if1", nodes, edges)
            .filter((o) => o.group === "currentUser").map((o) => o.path);
        expect(userPaths[0]).toBe("currentUser");
        expect(userPaths).toContain("currentUser._hid");
        expect(userPaths).toContain("currentUser.email");
    });
});

describe("upstreamVariablesKeys", () => {
    it("unions input keys of upstream Variables nodes, first assignment wins", () => {
        const nodes = [
            createNode("v1", createDescriptor({ id: WORKFLOW_NODE_TYPES.variables, freeformInputs: true }), { inputs: { a: 1, b: 2 } }),
            createNode("v2", createDescriptor({ id: WORKFLOW_NODE_TYPES.variables, freeformInputs: true }), { inputs: { b: 3, c: 4 } }),
            createNode("other", createDescriptor({ freeformInputs: true }), { inputs: { d: 5 } }),
        ];
        expect(upstreamVariablesKeys(nodes, new Set(["v1", "v2", "other"]))).toEqual(["a", "b", "c"]);
        expect(upstreamVariablesKeys(nodes, new Set(["v2"]))).toEqual(["b", "c"]);
    });
});

describe("nodePublishedOutputFields — ask-user form expansion", () => {
    const askUserDescriptor = createDescriptor({
        id: "workflow/data/askUser",
        group: "data",
        label: "Ask user input",
        branches: [DEFAULT_BRANCH],
    });
    // outputSchema mirror of the api descriptor (values: unknown, taskHid).
    askUserDescriptor.outputSchema = {
        values: { _hid: "workflowNodeField.values", type: "field", bundle: "B", fieldType: "unknown", name: "values", label: "Submitted values" },
        taskHid: { _hid: "workflowNodeField.taskHid", type: "field", bundle: "B", fieldType: "string", name: "taskHid", label: "Task hid" },
    } as INodeTypeDescriptor["outputSchema"];

    it("expands the inline form fields as typed values.<name> keys", () => {
        const legacyFormSchema = {
            amount: { _hid: "Field.1", type: "field", bundle: "B", fieldType: "number", name: "amount", label: "Amount" },
            note: { _hid: "Field.2", type: "field", bundle: "B", fieldType: "string", name: "note", label: "Note", optional: true },
        };
        const node = createNode("n1", askUserDescriptor, { config: { formSchema: legacyFormSchema } });
        const fields = nodePublishedOutputFields(node);
        expect(fields).toEqual([
            { key: "values.amount", fieldType: "number" },
            { key: "values.note", fieldType: "string" },
            { key: "taskHid", fieldType: "string" },
        ]);
    });

    it("falls back to the declared schema for an empty or unreadable form", () => {
        const empty = createNode("n1", askUserDescriptor, { config: {} });
        expect(nodePublishedOutputFields(empty).map((f) => f.key)).toEqual(["values", "taskHid"]);
        const broken = createNode("n2", askUserDescriptor, { config: { formSchema: "not a schema" } });
        expect(nodePublishedOutputFields(broken).map((f) => f.key)).toEqual(["values", "taskHid"]);
    });
});

describe("nodePublishedOutputFields — outputs a schema setting defines", () => {
    const appDescriptor = createDescriptor({
        id: "workflow/app/ai.herp.app/nodes/aiPrompt",
        group: "app",
        label: "AI Prompt",
        branches: [DEFAULT_BRANCH],
    });
    appDescriptor.outputSchema = {
        result: { _hid: "workflowNodeField.result", type: "field", bundle: "B", fieldType: "unknown", name: "result", label: "Result" },
        text: { _hid: "workflowNodeField.text", type: "field", bundle: "B", fieldType: "string", name: "text", label: "Answer text" },
    } as INodeTypeDescriptor["outputSchema"];
    appDescriptor.outputSchemaFrom = { result: "outputSchema" };

    it("types the output with the configured fields", () => {
        const outputSchema = {
            summary: { _hid: "Field.1", type: "field", bundle: "B", fieldType: "string", name: "summary", label: "Summary" },
            tone: { _hid: "Field.2", type: "field", bundle: "B", fieldType: "enumeration", name: "tone", label: "Tone", items: { neutral: "Neutral" } },
        };
        const node = createNode("n2", appDescriptor, { config: { outputSchema } });
        expect(nodePublishedOutputFields(node)).toEqual([
            { key: "result.summary", fieldType: "string" },
            { key: "result.tone", fieldType: "enumeration" },
            { key: "text", fieldType: "string" },
        ]);
    });

    it("keeps the declared output while the setting is empty or unreadable", () => {
        const empty = createNode("n2", appDescriptor, { config: {} });
        expect(nodePublishedOutputFields(empty).map((f) => f.key)).toEqual(["result", "text"]);
        const broken = createNode("n3", appDescriptor, { config: { outputSchema: "not a schema" } });
        expect(nodePublishedOutputFields(broken).map((f) => f.key)).toEqual(["result", "text"]);
    });
});

describe("withoutExpressionValues", () => {
    const schema: ISchema = {
        title: { _hid: "f.title", type: "field", bundle: "B", fieldType: "string", name: "title", label: "Title" },
        due: { _hid: "f.due", type: "field", bundle: "B", fieldType: "date", name: "due", label: "Due", optional: true },
    } as unknown as ISchema;

    it("drops expression-valued keys from schema AND values (expression = filled)", () => {
        const { schema: outSchema, values } = withoutExpressionValues(schema, {
            title: "Check", due: "{{date(now+7d)}}",
        });
        expect(Object.keys(outSchema)).toEqual(["title"]);
        expect(values).toEqual({ title: "Check" });
    });

    it("keeps plain values untouched", () => {
        const { schema: outSchema, values } = withoutExpressionValues(schema, { title: "Check", due: "2026-08-01" });
        expect(Object.keys(outSchema)).toEqual(["title", "due"]);
        expect(values).toEqual({ title: "Check", due: "2026-08-01" });
    });

    it("a required field carrying an expression no longer fails required", () => {
        const required: ISchema = {
            assigneeRole: { _hid: "f.role", type: "field", bundle: "B", fieldType: "reference", name: "assigneeRole", label: "Role", reference: { type: "Content__system__roles" } },
        } as unknown as ISchema;
        const { schema: outSchema } = withoutExpressionValues(required, { assigneeRole: "{{context(trigger:/actor)}}" });
        expect(Object.keys(outSchema)).toEqual([]);
    });
});

describe("parseSingleContextExpression", () => {
    it("parses a pure context pill into key and path", () => {
        expect(parseSingleContextExpression("{{context(nodes:list/items)}}"))
            .toEqual({ contextKey: "nodes", path: "list/items" });
        expect(parseSingleContextExpression("  {{context(trigger:data)}}  "))
            .toEqual({ contextKey: "trigger", path: "data" });
    });

    it("drops the fallback parameter", () => {
        expect(parseSingleContextExpression("{{context(nodes:list/items;defaultValue:x )}}"))
            .toEqual({ contextKey: "nodes", path: "list/items" });
    });

    it("rejects mixed templates, other expressions and non-strings", () => {
        expect(parseSingleContextExpression("x {{context(nodes:a)}}")).toBeUndefined();
        expect(parseSingleContextExpression("{{date(now)}}")).toBeUndefined();
        expect(parseSingleContextExpression(42)).toBeUndefined();
        expect(parseSingleContextExpression(undefined)).toBeUndefined();
    });
});

describe("fieldAtContextPath / elementFieldOf", () => {
    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
    const label: IField = { _hid: "f.label", type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label" };
    const schema = {
        list: {
            _hid: "n.list", type: "field", bundle: BUNDLE, fieldType: "document", name: "list", label: "List",
            fields: {
                items: {
                    _hid: "n.list.items", type: "field", bundle: BUNDLE, fieldType: "multiple", name: "items", label: "Items",
                    items: { _hid: "n.list.items.item", type: "field", bundle: BUNDLE, fieldType: "document", name: "item", label: "Item", fields: { label } },
                },
            },
        },
    } as unknown as ISchema;

    it("walks document fields along slash paths", () => {
        const found = fieldAtContextPath(schema, "list/items");
        expect(found?.fieldType).toBe("multiple");
        expect(fieldAtContextPath(schema, "list.items")?.fieldType).toBe("multiple");
        expect(fieldAtContextPath(schema, "list/missing")).toBeUndefined();
    });

    it("elementFieldOf yields the items field of a list, nothing else", () => {
        const element = elementFieldOf(fieldAtContextPath(schema, "list/items"));
        expect(element?.fieldType).toBe("document");
        expect(Object.keys((element as IField & { fields: ISchema }).fields)).toEqual(["label"]);
        expect(elementFieldOf(label)).toBeUndefined();
        expect(elementFieldOf(undefined)).toBeUndefined();
    });
});

describe("nodeSummaryLines", () => {
    const descriptor = createDescriptor({
        id: "workflow/data/fetch",
        summary: ["{config.bundle}/{config.entity}", "key: {config.key}", "{inputs.seconds}s"],
    });

    it("resolves config and input tokens against the live node values", () => {
        const node = createNode("n1", descriptor, {
            config: { bundle: "sales", entity: "orders", key: "" },
            inputs: { seconds: 10 },
        });
        expect(nodeSummaryLines(node)).toEqual(["sales/orders", "10s"]);
    });

    it("drops lines whose tokens are all empty and shows expressions as …", () => {
        const node = createNode("n1", descriptor, {
            config: { bundle: "sales" },
            inputs: { seconds: "{{context(vars:delay)}}" },
        });
        expect(nodeSummaryLines(node)).toEqual(["sales/", "…s"]);
        const empty = createNode("n2", descriptor, {});
        expect(nodeSummaryLines(empty)).toEqual([]);
    });

    it("returns nothing without summary templates", () => {
        const node = createNode("n1", createDescriptor({}), { config: { bundle: "x" } });
        expect(nodeSummaryLines(node)).toEqual([]);
    });

    it("{inputKeys} lists the freeform input keys (Variables/Value nodes)", () => {
        const descriptor = createDescriptor({ summary: ["{inputKeys}"], freeformInputs: true });
        const node = createNode("n1", descriptor, {
            inputs: { customerHid: "{{context(vars:x)}}", addressHid: null },
        });
        expect(nodeSummaryLines(node)).toEqual(["customerHid, addressHid"]);
        // No inputs yet → no chip.
        expect(nodeSummaryLines(createNode("n2", descriptor))).toEqual([]);
    });
});

describe("nodePublishedOutputFields — fetch entity expansion", () => {
    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
    const fetchDescriptor = createDescriptor({
        id: "workflow/data/fetch",
        outputSchema: {
            content: { _hid: "f.content", type: "field", bundle: BUNDLE, fieldType: "unknown", name: "content", label: "Content" },
        } as unknown as ISchema,
    });
    const entitySchemas = {
        "sales/orders": {
            customer: { _hid: "f.customer", type: "field", bundle: BUNDLE, fieldType: "string", name: "customer", label: "Customer" },
            quantity: { _hid: "f.quantity", type: "field", bundle: BUNDLE, fieldType: "number", name: "quantity", label: "Quantity" },
        } as unknown as ISchema,
    };

    it("descends into block variants and — with populateLevel — referenced entities", () => {
        const schemas = {
            "sales/inquiries": {
                customer: {
                    _hid: "f.block", type: "field", bundle: BUNDLE, fieldType: "block", name: "customer", label: "Customer",
                    fields: {
                        customerDetails: {
                            _hid: "f.det", type: "field", bundle: BUNDLE, fieldType: "document", name: "customerDetails", label: "Details",
                            fields: {
                                street: { _hid: "f.street", type: "field", bundle: BUNDLE, fieldType: "string", name: "street", label: "Street" },
                            },
                        },
                        existingCustomer: {
                            _hid: "f.ref", type: "field", bundle: BUNDLE, fieldType: "reference", name: "existingCustomer", label: "Existing",
                            reference: { type: "Content__sales__customers" },
                        },
                    },
                },
            } as unknown as ISchema,
            "sales/customers": {
                name: { _hid: "f.name", type: "field", bundle: BUNDLE, fieldType: "string", name: "name", label: "Name" },
            } as unknown as ISchema,
        };
        // Without populate: block variants expand, the reference stays a leaf.
        const plain = createNode("n4", fetchDescriptor, { config: { bundle: "sales", entity: "inquiries" } });
        const plainKeys = nodePublishedOutputFields(plain, schemas).map((f) => f.key);
        expect(plainKeys).toContain("content.customer.customerDetails.street");
        expect(plainKeys).not.toContain("content.customer.existingCustomer.name");
        // With populateLevel: the referenced entity's fields are reachable.
        const populated = createNode("n4", fetchDescriptor, { config: { bundle: "sales", entity: "inquiries", populateLevel: 1 } });
        expect(nodePublishedOutputFields(populated, schemas).map((f) => f.key))
            .toContain("content.customer.existingCustomer.name");
    });

    it("descends into nested document fields (whole schema, not one level)", () => {
        const nested = {
            "sales/orders": {
                address: {
                    _hid: "f.address", type: "field", bundle: BUNDLE, fieldType: "document", name: "address", label: "Address",
                    fields: {
                        city: { _hid: "f.city", type: "field", bundle: BUNDLE, fieldType: "string", name: "city", label: "City" },
                    },
                },
                customer: { _hid: "f.cust", type: "field", bundle: BUNDLE, fieldType: "reference", name: "customer", label: "Customer" },
            } as unknown as ISchema,
        };
        const node = createNode("n4", fetchDescriptor, { config: { bundle: "sales", entity: "orders" } });
        expect(nodePublishedOutputFields(node, nested)).toEqual([
            // The record's own hid, typed for reference-input compatibility.
            { key: "content._hid", fieldType: "hid" },
            { key: "content.address", fieldType: "document" },
            { key: "content.address.city", fieldType: "string" },
            // Reference stays a single hid-typed path (stored value IS a hid).
            { key: "content.customer", fieldType: "reference" },
            { key: "content.createdBy", fieldType: "hid" },
            { key: "content.createdAt", fieldType: "date" },
            { key: "content.updatedBy", fieldType: "hid" },
            { key: "content.updatedAt", fieldType: "date" },
        ]);
    });

    it("expands the bound entity's fields as typed content.<field> keys", () => {
        const node = createNode("n4", fetchDescriptor, { config: { bundle: "sales", entity: "orders" } });
        expect(nodePublishedOutputFields(node, entitySchemas)).toEqual([
            { key: "content._hid", fieldType: "hid" },
            { key: "content.customer", fieldType: "string" },
            { key: "content.quantity", fieldType: "number" },
            { key: "content.createdBy", fieldType: "hid" },
            { key: "content.createdAt", fieldType: "date" },
            { key: "content.updatedBy", fieldType: "hid" },
            { key: "content.updatedAt", fieldType: "date" },
        ]);
        // Conditions offer the expanded paths for the downstream node.
        const trigger = createNode("t", triggerDescriptor);
        const options = conditionFieldOptions("n2", [trigger, node, createNode("n2", ifDescriptor)],
            [createEdge("t", "n4"), createEdge("n4", "n2")], entitySchemas);
        expect(options.map((o) => o.path)).toContain("nodes.n4.content.customer");
    });

    it("falls back to the declared schema without binding or schemas", () => {
        const unbound = createNode("n4", fetchDescriptor, {});
        expect(nodePublishedOutputFields(unbound, entitySchemas)).toEqual([{ key: "content", fieldType: "unknown" }]);
        const bound = createNode("n4", fetchDescriptor, { config: { bundle: "sales", entity: "orders" } });
        expect(nodePublishedOutputFields(bound)).toEqual([{ key: "content", fieldType: "unknown" }]);
    });

    it("expands create/update outputs the same way, with a typed record hid", () => {
        for (const id of ["workflow/data/create", "workflow/data/update"]) {
            const descriptor = createDescriptor({ id, outputSchema: fetchDescriptor.outputSchema });
            const node = createNode("n5", descriptor, { config: { bundle: "sales", entity: "orders" } });
            const fields = nodePublishedOutputFields(node, entitySchemas);
            expect(fields).toEqual([
                { key: "content._hid", fieldType: "hid" },
                { key: "content.customer", fieldType: "string" },
                { key: "content.quantity", fieldType: "number" },
                { key: "content.createdBy", fieldType: "hid" },
                { key: "content.createdAt", fieldType: "date" },
                { key: "content.updatedBy", fieldType: "hid" },
                { key: "content.updatedAt", fieldType: "date" },
            ]);
        }
        // The synthetic hid carries the entity's content type, so it passes
        // the picker's reference-compatibility gate for matching inputs.
        const createNodeInstance = createNode("n5",
            createDescriptor({ id: "workflow/data/create", outputSchema: fetchDescriptor.outputSchema }),
            { config: { bundle: "sales", entity: "orders" } });
        const nested = nodeOutputFields(createNodeInstance, { entitySchemas });
        const content = nested.content as { fields?: Record<string, { fieldType?: string; idType?: string }> };
        expect(content.fields?._hid).toMatchObject({ fieldType: "hid", idType: "Content__sales__orders" });
    });
});

describe("conditionFieldOptions — loop.item element expansion", () => {
    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
    const fetchListDescriptor = createDescriptor({
        id: "workflow/data/fetchList",
        outputSchema: {
            items: { _hid: "f.items", type: "field", bundle: BUNDLE, fieldType: "unknown", name: "items", label: "Items" },
        } as unknown as ISchema,
    });
    const entitySchemas = {
        "sales/orders": {
            customer: { _hid: "f.customer", type: "field", bundle: BUNDLE, fieldType: "string", name: "customer", label: "Customer" },
            quantity: { _hid: "f.quantity", type: "field", bundle: BUNDLE, fieldType: "number", name: "quantity", label: "Quantity" },
        } as unknown as ISchema,
    };
    const nodes = [
        createNode("t", triggerDescriptor),
        createNode("fl", fetchListDescriptor, { config: { bundle: "sales", entity: "orders" } }),
        {
            ...createNode("f1", forEachDescriptor, { inputs: { items: "{{context(nodes:fl/items)}}" } }),
            type: WORKFLOW_GROUP_NODE_TYPE,
        },
        { ...createNode("if1", ifDescriptor), parentNode: "f1" },
    ];
    const edges = [createEdge("t", "fl"), createEdge("fl", "f1")];

    it("offers typed loop.item.<field> paths inside a ForEach bound to a typed list", () => {
        const options = conditionFieldOptions("if1", nodes, edges, entitySchemas);
        const byPath = new Map(options.map((o) => [o.path, o.fieldType]));
        expect(byPath.get("loop.item")).toBe("document");
        expect(byPath.get("loop.item._hid")).toBe("hid");
        expect(byPath.get("loop.item.customer")).toBe("string");
        expect(byPath.get("loop.item.quantity")).toBe("number");
        expect(byPath.get("loop.index")).toBe("number");
    });

    it("every list-typed path gets a number-typed count() twin as computed key", () => {
        const options = conditionFieldOptions("if1", nodes, edges, entitySchemas);
        const itemsIndex = options.findIndex((o) => o.path === "nodes.fl.items");
        expect(options[itemsIndex]?.fieldType).toBe("multiple");
        const twin = options[itemsIndex + 1];
        // Adjacent to its source path (keeps the Autocomplete groups intact).
        expect(twin).toEqual({
            path: "{{context(nodes:fl.items;;count)}}",
            label: "count(nodes.fl.items)",
            group: "nodes",
            fieldType: "number",
        });
    });

    it("keeps the bare untyped loop.item without a resolvable items binding", () => {
        const untypedNodes = nodes.map((node) =>
            (node.id === "f1" ? { ...node, data: { ...node.data, inputs: { items: "{{date(now)}}" } } } : node));
        const options = conditionFieldOptions("if1", untypedNodes, edges, entitySchemas);
        const byPath = new Map(options.map((o) => [o.path, o.fieldType]));
        expect(byPath.has("loop.item")).toBe(true);
        expect(byPath.get("loop.item")).toBeUndefined();
        expect(byPath.has("loop.item.customer")).toBe(false);
    });
});

describe("initialNodeConfig", () => {
    it("starts a node without a preset with an empty config", () => {
        expect(initialNodeConfig(createDescriptor())).toEqual({});
    });

    it("copies the descriptor preset (Ask user input opens on the triggering device)", () => {
        const descriptor = createDescriptor({
            id: WORKFLOW_NODE_TYPES.askUser,
            initialConfig: { mode: "triggerDevice", nested: { list: ["a"] } },
        });
        const config = initialNodeConfig(descriptor);
        expect(config).toEqual({ mode: "triggerDevice", nested: { list: ["a"] } });
        // A copy: editing the new node never mutates the shared descriptor preset.
        (config.nested as { list: string[] }).list.push("b");
        expect(descriptor.initialConfig).toEqual({ mode: "triggerDevice", nested: { list: ["a"] } });
    });

    it("ignores a malformed preset", () => {
        expect(initialNodeConfig({ initialConfig: ["mode"] as unknown as Record<string, unknown> })).toEqual({});
    });
});

describe("task node behaviors", () => {
    it("gives Ask user form buttons and Show information acknowledge-only buttons", () => {
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.askUser).taskButtons).toBe("form");
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.showInformation).taskButtons).toBe("ack");
        // Show information has no inline form designer.
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.showInformation).userForm).toBeUndefined();
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.fetch).taskButtons).toBeUndefined();
    });

    it("gives Scan code non-submitting custom buttons and no inline form designer", () => {
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.scanCode).taskButtons).toBe("dismiss");
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.scanCode).userForm).toBeUndefined();
    });

    it("publishes the declared Scan code outputs as pills", () => {
        const descriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.scanCode, label: "Scan code" });
        descriptor.outputSchema = {
            code: { _hid: "workflowNodeField.code", type: "field", bundle: "B", fieldType: "string", name: "code", label: "Code", optional: true },
            format: { _hid: "workflowNodeField.format", type: "field", bundle: "B", fieldType: "string", name: "format", label: "Format", optional: true },
            taskHid: { _hid: "workflowNodeField.taskHid", type: "field", bundle: "B", fieldType: "string", name: "taskHid", label: "Task hid" },
            submittedBy: { _hid: "workflowNodeField.submittedBy", type: "field", bundle: "B", fieldType: "reference", name: "submittedBy", label: "Submitted by" },
            button: { _hid: "workflowNodeField.button", type: "field", bundle: "B", fieldType: "string", name: "button", label: "Pressed button" },
        } as INodeTypeDescriptor["outputSchema"];
        const node = createNode("n1", descriptor, { config: { formats: ["ean13"], pattern: "\\d{13}" } });
        expect(nodePublishedOutputKeys(node)).toEqual(["code", "format", "taskHid", "submittedBy", "button"]);
    });

    it("publishes the declared Show information outputs as pills", () => {
        const descriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.showInformation, label: "Show information" });
        descriptor.outputSchema = {
            taskHid: { _hid: "workflowNodeField.taskHid", type: "field", bundle: "B", fieldType: "string", name: "taskHid", label: "Task hid" },
            submittedBy: { _hid: "workflowNodeField.submittedBy", type: "field", bundle: "B", fieldType: "reference", name: "submittedBy", label: "Acknowledged by" },
            button: { _hid: "workflowNodeField.button", type: "field", bundle: "B", fieldType: "string", name: "button", label: "Pressed button" },
        } as INodeTypeDescriptor["outputSchema"];
        const node = createNode("n1", descriptor, { config: { buttons: [{ key: "btn1" }] } });
        expect(nodePublishedOutputKeys(node)).toEqual(["taskHid", "submittedBy", "button"]);
    });
});

describe("scan trigger payload", () => {
    const scanTrigger = createDescriptor({
        id: WORKFLOW_NODE_TYPES.triggerScan,
        group: "trigger",
        label: "Scan trigger",
        trigger: true,
        outputSchema: { data: schemaField("data"), actor: schemaField("actor", "string"), source: schemaField("source", "string") },
    });
    const payloadSchema = {
        order: { _hid: "Field.1", type: "field", bundle: "B", fieldType: "reference", name: "order", label: "Order" },
        station: { _hid: "Field.2", type: "field", bundle: "B", fieldType: "string", name: "station", label: "Station", optional: true },
    };

    it("edits the payload with the inline form designer in payload mode", () => {
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.triggerScan).userForm).toBe("payload");
        expect(nodeTypeBehavior(WORKFLOW_NODE_TYPES.askUser).userForm).toBe("task");
    });

    it("types trigger.data from the payload form", () => {
        const trigger = createNode("t1", scanTrigger, { config: { key: "pick", payloadSchema } });
        const fields = triggerOutputFields(trigger, { entitySchemas: {} });
        expect(Object.keys(fields)).toEqual(["data", "actor", "source"]);
        expect(fields.data.fieldType).toBe("document");
        expect(Object.keys((fields.data as IField & { fields: ISchema }).fields)).toEqual(["order", "station"]);

        const options = conditionFieldOptions("a1", [trigger, createNode("a1", ifDescriptor)], [createEdge("t1", "a1")])
            .filter((option) => option.group === "trigger");
        expect(options.map((option) => [option.path, option.fieldType])).toEqual([
            ["trigger.data.order", "reference"],
            ["trigger.data.station", "string"],
            ["trigger.actor", "string"],
            ["trigger.source", "string"],
        ]);
    });

    it("keeps the declared data field without a payload form", () => {
        const trigger = createNode("t1", scanTrigger, { config: { key: "pick" } });
        expect(triggerOutputFields(trigger, { entitySchemas: {} }).data.fieldType).toBe("unknown");
        expect(triggerOutputFields(undefined, { entitySchemas: {} })).toEqual({});
    });
});
