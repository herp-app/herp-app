import { describe, it, expect } from "vitest";
import type { Edge, Node } from "reactflow";
import type { IField, ISchema, IWorkflow } from "herp-types";
import { WORKFLOW_MAX_CONTAINER_DEPTH, WORKFLOW_NODE_TYPES } from "herp-types";
import { resolveContextValue } from "herp-context";
import type { INodeTypeDescriptor, WorkflowNodeData } from "./workflowTypes";
import {
    DEFAULT_BRANCH,
    LOOP_NESTING_LIMIT_REASON,
    LOOP_PARENT_NOT_CONTAINER_REASON,
    LOOP_SUSPENDING_REASON,
    LOOP_TRIGGER_REASON,
    WORKFLOW_COMMENT_NODE_TYPE,
    WORKFLOW_EDGE_TYPE,
    WORKFLOW_GROUP_NODE_TYPE,
    WORKFLOW_NODE_TYPE,
    WORKFLOW_PLACEHOLDER_NODE_TYPE,
    canPlaceInContainer,
    containerStructureErrors,
    fitContainerSizes,
    fromReactFlow,
    extractWorkflowMeta,
    leaveContainerTarget,
    resolveContainerDrop,
    toReactFlow,
    upstreamNodesByDistance,
    withContainerStructureErrors,
    withLevelEdgeZIndex,
    withLevelZIndex,
} from "./workflowMapping";
import { conditionFieldOptions, loopScopeSchemas } from "./nodeOutputSchemas";
import { contextSchemaTree } from "../../../../components/fields/dataInputField/pillSelector/contextTreeItems";

/**
 * @file Unit tests of nested loop containers in the workflow designer: mapping nested parents
 * (parents-first order, innermost-first sizing, no clamped extents, broken parent chains), the
 * per-level canvas layering, dropping nodes into / out of / between loop levels incl. the
 * engine's nesting limit and the pausing-node gate, the picker filter, container growth, the
 * "move out of loop" target, the structural error chips, the nested upstream scope and the pill /
 * condition entries of the innermost (`loop`) and every enclosing (`loops`) loop — incl. a While's
 * own conditions, which evaluate in the While's own iteration scope.
 */

// ── Helpers ────────────────────────────────────────────────────────────────

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function createDescriptor(overrides: Partial<INodeTypeDescriptor> = {}): INodeTypeDescriptor {
    return {
        id: WORKFLOW_NODE_TYPES.fetch,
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

const plainDescriptor = createDescriptor();
const triggerDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.triggerContentEvent,
    group: "trigger",
    label: "Content event",
    trigger: true,
});
const forEachDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.forEach,
    group: "logic",
    label: "For each",
    container: true,
});
const whileDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.while,
    group: "logic",
    label: "While",
    container: true,
});
const askUserDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.askUser,
    label: "Ask user input",
    alwaysSuspends: true,
});
const commentDescriptor = createDescriptor({
    id: WORKFLOW_NODE_TYPES.comment,
    group: "utility",
    label: "Comment",
    branches: [],
    decorative: true,
});

function field(name: string, fieldType: string, extra: Record<string, unknown> = {}): IField {
    return { _hid: `f.${name}`, type: "field", bundle: BUNDLE, fieldType, name, label: name, ...extra } as unknown as IField;
}

/** A canvas node; `parentNode` set when `parent` is given. */
function node(
    id: string,
    descriptor: INodeTypeDescriptor,
    options: {
        parent?: string;
        position?: { x: number; y: number };
        data?: Partial<WorkflowNodeData>;
    } = {},
): Node<WorkflowNodeData> {
    const out: Node<WorkflowNodeData> = {
        id,
        type: descriptor.container ? WORKFLOW_GROUP_NODE_TYPE : descriptor.decorative ? WORKFLOW_COMMENT_NODE_TYPE : WORKFLOW_NODE_TYPE,
        position: options.position ?? { x: 0, y: 0 },
        data: { descriptor, config: {}, inputs: {}, ...options.data },
    };
    if (options.parent) out.parentNode = options.parent;
    return out;
}

/** A loop container node with an explicit canvas size. */
function group(
    id: string,
    options: { parent?: string; position?: { x: number; y: number }; width?: number; height?: number; descriptor?: INodeTypeDescriptor; data?: Partial<WorkflowNodeData> } = {},
): Node<WorkflowNodeData> {
    return {
        ...node(id, options.descriptor ?? forEachDescriptor, options),
        style: { width: options.width ?? 480, height: options.height ?? 280 },
    };
}

/** The node as ReactFlow hands it to a drag handler: measured size plus the
 *  absolute position next to the (relative) one. */
function dragged(
    base: Node<WorkflowNodeData>,
    positionAbsolute: { x: number; y: number },
    size: { width: number; height: number } = { width: 100, height: 40 },
): Node<WorkflowNodeData> {
    return { ...base, positionAbsolute, width: size.width, height: size.height };
}

function edge(source: string, target: string): Edge {
    return { id: `${source}__${DEFAULT_BRANCH}__${target}`, source, sourceHandle: DEFAULT_BRANCH, target, type: WORKFLOW_EDGE_TYPE };
}

function workflow(nodes: IWorkflow["nodes"], edges: IWorkflow["edges"] = []): IWorkflow {
    return { _hid: "Workflow.1", type: "workflow", bundle: "Bundle.1", name: "test", label: "Test", nodes, edges };
}

function descriptorMap(...descriptors: INodeTypeDescriptor[]): Map<string, INodeTypeDescriptor> {
    return new Map(descriptors.map((d) => [d.id, d]));
}

// ── Mapping ────────────────────────────────────────────────────────────────

describe("toReactFlow — nested containers", () => {
    it("orders every parent before its children at any depth and leaves children free to be dragged out", () => {
        const { nodes } = toReactFlow(workflow([
            { id: "leaf", nodeType: plainDescriptor.id, position: { x: 20, y: 60 }, parent: "inner" },
            { id: "inner", nodeType: forEachDescriptor.id, position: { x: 40, y: 60 }, parent: "outer" },
            { id: "outer", nodeType: forEachDescriptor.id, position: { x: 100, y: 100 } },
            { id: "t", nodeType: triggerDescriptor.id, position: { x: 0, y: 0 } },
        ]), descriptorMap(plainDescriptor, forEachDescriptor, triggerDescriptor));

        const index = (id: string): number => nodes.findIndex((n) => n.id === id);
        expect(index("outer")).toBeLessThan(index("inner"));
        expect(index("inner")).toBeLessThan(index("leaf"));
        expect(nodes.find((n) => n.id === "inner")?.parentNode).toBe("outer");
        expect(nodes.find((n) => n.id === "leaf")?.parentNode).toBe("inner");
        // No extent clamp: dragging a child out of its loop reparents it on drop.
        expect(nodes.every((n) => n.extent === undefined)).toBe(true);
    });

    it("sizes nested containers innermost-first so the outer box fits the grown inner box", () => {
        const { nodes } = toReactFlow(workflow([
            { id: "outer", nodeType: forEachDescriptor.id, position: { x: 0, y: 0 } },
            { id: "inner", nodeType: forEachDescriptor.id, position: { x: 40, y: 60 }, parent: "outer" },
            { id: "leaf", nodeType: plainDescriptor.id, position: { x: 500, y: 300 }, parent: "inner" },
        ]), descriptorMap(plainDescriptor, forEachDescriptor));

        expect(nodes.find((n) => n.id === "inner")?.style).toEqual({ width: 760, height: 440 });
        // inner's right/bottom edge (40 + 760, 60 + 440) plus the nested margin.
        expect(nodes.find((n) => n.id === "outer")?.style).toEqual({ width: 840, height: 540 });
    });

    it("renders nodes with an unknown or cyclic parent on the top level and flags them", () => {
        const { nodes } = toReactFlow(workflow([
            { id: "orphan", nodeType: plainDescriptor.id, position: { x: 0, y: 0 }, parent: "ghost" },
            { id: "c1", nodeType: forEachDescriptor.id, position: { x: 0, y: 0 }, parent: "c2" },
            { id: "c2", nodeType: forEachDescriptor.id, position: { x: 0, y: 0 }, parent: "c1" },
        ]), descriptorMap(plainDescriptor, forEachDescriptor));

        const orphan = nodes.find((n) => n.id === "orphan");
        expect(orphan?.parentNode).toBeUndefined();
        expect(orphan?.data.errors?.join(" ")).toContain('"ghost"');
        // Durable flag — revalidation re-derives the chip from it.
        expect(orphan?.data.parentError).toContain('"ghost"');
        // The first node of the cycle is detached; the chain stays valid.
        const c1 = nodes.find((n) => n.id === "c1");
        expect(c1?.parentNode).toBeUndefined();
        expect(c1?.data.errors?.join(" ")).toContain("cycle");
        expect(c1?.data.parentError).toContain("cycle");
        expect(nodes.find((n) => n.id === "c2")?.data.parentError).toBeUndefined();
        expect(nodes.find((n) => n.id === "c2")?.parentNode).toBe("c1");
    });

    it("round-trips nested parents through to/fromReactFlow", () => {
        const source = workflow([
            { id: "outer", nodeType: forEachDescriptor.id, position: { x: 100, y: 100 } },
            { id: "inner", nodeType: whileDescriptor.id, position: { x: 40, y: 60 }, parent: "outer" },
            { id: "leaf", nodeType: plainDescriptor.id, position: { x: 20, y: 60 }, parent: "inner" },
        ]);
        const { nodes, edges } = toReactFlow(source, descriptorMap(plainDescriptor, forEachDescriptor, whileDescriptor));
        const saved = fromReactFlow(nodes, edges, extractWorkflowMeta(source));
        expect(saved.nodes?.find((n) => n.id === "inner")?.parent).toBe("outer");
        expect(saved.nodes?.find((n) => n.id === "leaf")?.parent).toBe("inner");
        expect(saved.nodes?.find((n) => n.id === "outer")?.parent).toBeUndefined();
    });
});

// ── Layering ───────────────────────────────────────────────────────────────

describe("canvas layering of nested levels", () => {
    const nodes: Node[] = [
        node("t", triggerDescriptor),
        group("outer"),
        node("a", plainDescriptor, { parent: "outer" }),
        group("inner", { parent: "outer" }),
        node("b", plainDescriptor, { parent: "inner" }),
        node("c", plainDescriptor, { parent: "inner" }),
        { ...node("note", commentDescriptor), zIndex: -1001 },
        { id: "placeholder:loopstart:inner", type: WORKFLOW_PLACEHOLDER_NODE_TYPE, parentNode: "inner", position: { x: 0, y: 0 }, data: { kind: "loopStart", containerId: "inner" } },
    ];

    it("lifts every node above its container — two layers per nesting level", () => {
        const layered = new Map(withLevelZIndex(nodes).map((n) => [n.id, n.zIndex]));
        expect(layered.get("t")).toBeUndefined();
        expect(layered.get("outer")).toBeUndefined();
        expect(layered.get("a")).toBe(2);
        expect(layered.get("inner")).toBe(2);
        expect(layered.get("b")).toBe(4);
        // Overlays inside a container follow its level; comments stay behind.
        expect(layered.get("placeholder:loopstart:inner")).toBe(4);
        expect(layered.get("note")).toBe(-1001);
    });

    it("draws a level's edges above its container body but below the level's nodes", () => {
        const layered = withLevelEdgeZIndex([edge("t", "outer"), edge("a", "inner"), edge("b", "c")], nodes);
        expect(layered.map((e) => e.zIndex)).toEqual([undefined, 1, 3]);
    });
});

// ── Drop resolution ────────────────────────────────────────────────────────

describe("resolveContainerDrop", () => {
    //  outer (level 1)  abs box x 100..1000, y 100..700
    //    inner (level 2) abs box x 140..740,  y 160..560
    //      c3 (level 3)  abs box x 160..460,  y 220..420
    //  side (level 1, top level, far right)
    const outer = group("outer", { position: { x: 100, y: 100 }, width: 900, height: 600 });
    const inner = group("inner", { parent: "outer", position: { x: 40, y: 60 }, width: 600, height: 400 });
    const c3 = group("c3", { parent: "inner", position: { x: 20, y: 60 }, width: 300, height: 200 });
    const side = group("side", { position: { x: 1200, y: 100 } });
    const base = [outer, inner, c3, side];

    it("drops into the innermost container under the node's center, position relative to it", () => {
        const plain = node("p", plainDescriptor, { position: { x: 550, y: 200 } });
        expect(resolveContainerDrop(dragged(plain, { x: 550, y: 200 }), [...base, plain]))
            .toEqual({ kind: "move", parentId: "inner", position: { x: 410, y: 48 } });

        const intoC3 = { ...plain, position: { x: 250, y: 280 } };
        expect(resolveContainerDrop(dragged(intoC3, { x: 250, y: 280 }), [...base, intoC3]))
            .toEqual({ kind: "move", parentId: "c3", position: { x: 90, y: 60 } });
    });

    it("moves a container into another container while the nesting limit holds", () => {
        const loose = group("loose", { position: { x: 500, y: 300 } });
        expect(resolveContainerDrop(dragged(loose, { x: 500, y: 300 }, { width: 200, height: 100 }), [...base, loose]))
            .toEqual({ kind: "move", parentId: "inner", position: { x: 360, y: 140 } });
    });

    it("refuses a container that would exceed the nesting limit — including the levels it carries", () => {
        expect(WORKFLOW_MAX_CONTAINER_DEPTH).toBe(3);
        const loose = group("loose", { position: { x: 200, y: 250 } });
        expect(resolveContainerDrop(dragged(loose, { x: 200, y: 250 }, { width: 200, height: 100 }), [...base, loose]))
            .toEqual({ kind: "refused", containerId: "c3", reason: LOOP_NESTING_LIMIT_REASON });

        // `carrier` holds a loop of its own (2 levels): fine inside a
        // level-1 container, too deep inside a level-2 one.
        const carrier = group("carrier", { position: { x: 750, y: 600 } });
        const carried = group("carried", { parent: "carrier", position: { x: 16, y: 48 } });
        const all = [...base, carrier, carried];
        expect(resolveContainerDrop(dragged(carrier, { x: 750, y: 600 }, { width: 200, height: 100 }), all))
            .toMatchObject({ kind: "move", parentId: "outer" });
        expect(resolveContainerDrop(dragged(carrier, { x: 500, y: 300 }, { width: 200, height: 100 }), all))
            .toEqual({ kind: "refused", containerId: "inner", reason: LOOP_NESTING_LIMIT_REASON });
    });

    it("drags a nested node out to the enclosing level or to the top level", () => {
        const deep = node("deep", plainDescriptor, { parent: "c3", position: { x: 20, y: 60 } });
        const all = [...base, deep];
        expect(resolveContainerDrop(dragged(deep, { x: 800, y: 600 }), all))
            .toEqual({ kind: "move", parentId: "outer", position: { x: 700, y: 500 } });
        expect(resolveContainerDrop(dragged(deep, { x: 2000, y: 2000 }), all))
            .toEqual({ kind: "move", parentId: undefined, position: { x: 2000, y: 2000 } });
    });

    it("stays on its level while the center remains inside the current container (position clamped)", () => {
        const deep = node("deep", plainDescriptor, { parent: "c3", position: { x: -5, y: 10 } });
        expect(resolveContainerDrop(dragged(deep, { x: 155, y: 230 }), [...base, deep]))
            .toEqual({ kind: "stay", position: { x: 16, y: 48 } });
    });

    it("refuses pausing nodes and triggers inside any loop", () => {
        const ask = node("ask", askUserDescriptor, { position: { x: 550, y: 200 } });
        expect(resolveContainerDrop(dragged(ask, { x: 550, y: 200 }), [...base, ask]))
            .toEqual({ kind: "refused", containerId: "inner", reason: LOOP_SUSPENDING_REASON });
        const trigger = node("t", triggerDescriptor, { position: { x: 550, y: 200 } });
        expect(resolveContainerDrop(dragged(trigger, { x: 550, y: 200 }), [...base, trigger]))
            .toEqual({ kind: "refused", containerId: "inner", reason: LOOP_TRIGGER_REASON });
    });

    it("never captures comment boxes and never drops a container into its own children", () => {
        const note = node("note", commentDescriptor, { position: { x: 550, y: 200 } });
        expect(resolveContainerDrop(dragged(note, { x: 550, y: 200 }), [...base, note]))
            .toEqual({ kind: "stay", position: { x: 550, y: 200 } });
        // outer's center lies over its own descendants inner/c3.
        expect(resolveContainerDrop(dragged(outer, { x: 100, y: 100 }, { width: 900, height: 600 }), base))
            .toEqual({ kind: "stay", position: { x: 100, y: 100 } });
    });
});

describe("canPlaceInContainer (node pickers inside loops)", () => {
    const nodes = [
        group("l1"),
        group("l2", { parent: "l1" }),
        group("l3", { parent: "l2" }),
    ];

    it("offers loops only while the nesting limit leaves room", () => {
        expect(canPlaceInContainer(forEachDescriptor, "l1", nodes)).toBe(true);
        expect(canPlaceInContainer(whileDescriptor, "l2", nodes)).toBe(true);
        expect(canPlaceInContainer(forEachDescriptor, "l3", nodes)).toBe(false);
        expect(canPlaceInContainer(plainDescriptor, "l3", nodes)).toBe(true);
    });

    it("never offers pausing nodes, triggers or comments inside a loop", () => {
        expect(canPlaceInContainer(askUserDescriptor, "l1", nodes)).toBe(false);
        expect(canPlaceInContainer(triggerDescriptor, "l1", nodes)).toBe(false);
        expect(canPlaceInContainer(commentDescriptor, "l1", nodes)).toBe(false);
    });
});

// ── Container growth / leaving a loop ──────────────────────────────────────

describe("fitContainerSizes", () => {
    it("grows every enclosing container to fit its children, innermost first", () => {
        const fitted = fitContainerSizes([
            group("outer"),
            group("inner", { parent: "outer", position: { x: 40, y: 60 } }),
            node("leaf", plainDescriptor, { parent: "inner", position: { x: 600, y: 300 } }),
        ]);
        expect(fitted.find((n) => n.id === "inner")?.style).toEqual({ width: 860, height: 440 });
        expect(fitted.find((n) => n.id === "outer")?.style).toEqual({ width: 940, height: 540 });
    });

    it("never shrinks and keeps the array identity when everything fits", () => {
        const nodes = [
            group("big", { width: 2000, height: 2000 }),
            node("leaf", plainDescriptor, { parent: "big", position: { x: 20, y: 60 } }),
        ];
        expect(fitContainerSizes(nodes)).toBe(nodes);
    });
});

describe("leaveContainerTarget", () => {
    const outer = group("outer", { position: { x: 100, y: 100 }, width: 900, height: 600 });
    const inner = group("inner", { parent: "outer", position: { x: 40, y: 60 }, width: 600, height: 400 });

    it("moves a nested node one level up, right of the loop it leaves", () => {
        const leaf = node("leaf", plainDescriptor, { parent: "inner" });
        expect(leaveContainerTarget(leaf, [outer, inner, leaf])).toEqual({ parentId: "outer", position: { x: 700, y: 60 } });
        const child = node("child", plainDescriptor, { parent: "outer" });
        expect(leaveContainerTarget(child, [outer, inner, child])).toEqual({ parentId: undefined, position: { x: 1060, y: 100 } });
    });

    it("skips enclosing loops the node may not run in", () => {
        const ask = node("ask", askUserDescriptor, { parent: "inner" });
        expect(leaveContainerTarget(ask, [outer, inner, ask])).toEqual({ parentId: undefined, position: { x: 1060, y: 100 } });
    });
});

// ── Structural error chips ─────────────────────────────────────────────────

describe("containerStructureErrors", () => {
    const nodes = [
        group("l1"),
        group("l2", { parent: "l1" }),
        group("l3", { parent: "l2" }),
        group("l4", { parent: "l3" }),
        node("ask", askUserDescriptor, { parent: "l1" }),
        node("p", plainDescriptor, { parent: "l2" }),
        node("x", plainDescriptor),
        node("y", plainDescriptor, { parent: "x" }),
    ];

    it("mirrors the engine's save gate: nesting depth, pausing nodes, non-loop parents", () => {
        const errors = containerStructureErrors(nodes);
        expect(errors.get("l4")).toEqual([LOOP_NESTING_LIMIT_REASON]);
        expect(errors.get("ask")).toEqual([LOOP_SUSPENDING_REASON]);
        expect(errors.get("y")).toEqual([LOOP_PARENT_NOT_CONTAINER_REASON]);
        for (const clean of ["l1", "l2", "l3", "p", "x"]) expect(errors.has(clean)).toBe(false);
    });

    it("merges the errors into the node data without touching clean nodes", () => {
        const withErrors = withContainerStructureErrors(nodes);
        expect(withErrors.find((n) => n.id === "l4")?.data.errors).toEqual([LOOP_NESTING_LIMIT_REASON]);
        expect(withErrors.find((n) => n.id === "p")).toBe(nodes.find((n) => n.id === "p"));
    });
});

// ── Data scope ─────────────────────────────────────────────────────────────

describe("upstream scope in nested loops", () => {
    it("an inner-loop node sees its siblings, the inner loop's predecessors and everything upstream of the outer loop", () => {
        const nodes = [
            node("t", triggerDescriptor),
            node("fl", plainDescriptor),
            group("outer"),
            node("a", plainDescriptor, { parent: "outer" }),
            group("inner", { parent: "outer" }),
            node("b", plainDescriptor, { parent: "inner" }),
            node("c", plainDescriptor, { parent: "inner" }),
        ];
        const edges = [edge("t", "fl"), edge("fl", "outer"), edge("a", "inner"), edge("b", "c")];
        expect(upstreamNodesByDistance("c", nodes, edges)).toEqual(["b", "a", "fl", "t"]);
    });
});

describe("loop scope of nested loops (pill picker and conditions)", () => {
    const fetchListDescriptor = createDescriptor({
        id: WORKFLOW_NODE_TYPES.fetchList,
        outputSchema: { items: field("items", "unknown") } as unknown as ISchema,
    });
    const entitySchemas: Record<string, ISchema> = {
        "sales/positions": {
            customer: field("customer", "string"),
            steps: field("steps", "multiple", {
                items: field("step", "document", { fields: { machine: field("machine", "string") } }),
            }),
        } as unknown as ISchema,
    };
    const fetchList = node("fl", fetchListDescriptor, { data: { config: { bundle: "sales", entity: "positions" } } });
    const outer = group("outer", { data: { label: "Positions", inputs: { items: "{{context(nodes:fl/items)}}" } } });
    const inner = group("inner", { parent: "outer", data: { label: "Steps", inputs: { items: "{{context(loop:item/steps)}}" } } });
    const nodes = [
        node("t", triggerDescriptor),
        fetchList,
        outer,
        node("a", plainDescriptor, { parent: "outer" }),
        inner,
        node("c", plainDescriptor, { parent: "inner" }),
    ];
    const edges = [edge("t", "fl"), edge("fl", "outer"), edge("a", "inner")];
    const fieldsOf = (value: IField | undefined): ISchema => (value as IField & { fields?: ISchema } | undefined)?.fields ?? {};

    it("publishes the innermost loop as `loop` and every enclosing loop under `loops`, labelled by its container", () => {
        const scope = loopScopeSchemas("c", nodes, edges, { entitySchemas });
        expect(scope.loop?.item?.fieldType).toBe("document");
        expect(fieldsOf(scope.loop?.item).machine?.fieldType).toBe("string");
        expect(scope.loop?.index?.fieldType).toBe("number");

        const loops = scope.loops ?? {};
        expect(Object.keys(loops)).toEqual(["outer", "inner"]);
        expect(loops.outer).toMatchObject({ fieldType: "document", label: "Positions" });
        expect(fieldsOf(fieldsOf(loops.outer).item).customer?.fieldType).toBe("string");
        expect(fieldsOf(loops.outer).index?.fieldType).toBe("number");
        expect(loops.inner).toMatchObject({ label: "Steps" });
        expect(fieldsOf(fieldsOf(loops.inner).item).machine?.fieldType).toBe("string");
    });

    it("offers `loops` picker entries whose insert path the engine resolves", () => {
        const loops = loopScopeSchemas("c", nodes, edges, { entitySchemas }).loops ?? {};
        const tree = contextSchemaTree(loops, field("target", "number"));
        expect(tree.map((entry) => [entry.path, entry.label])).toEqual([["outer", "Positions"], ["inner", "Steps"]]);
        const index = tree[0].children.find((entry) => entry.path === "outer.index");
        expect(index).toMatchObject({ label: "Iteration index", disabled: false });
        // The picker inserts `{{context(loops:/outer.index)}}` — the engine's
        // `loops` scope holds every enclosing loop by container id.
        const runtime = { loops: { values: { outer: { item: {}, index: 3 }, inner: { item: {}, index: 1 } } } };
        expect(resolveContextValue(runtime, "loops", `/${index?.path ?? ""}`)).toBe(3);
    });

    it("types an inner loop's items read through `loops:` as well", () => {
        const viaLoops = nodes.map((n) => (n.id === "inner"
            ? { ...n, data: { ...n.data, inputs: { items: "{{context(loops:/outer.item.steps)}}" } } }
            : n));
        const scope = loopScopeSchemas("c", viaLoops, edges, { entitySchemas });
        expect(fieldsOf(scope.loop?.item).machine?.fieldType).toBe("string");
    });

    it("publishes `loop` only inside a single loop and nothing on the top level", () => {
        const single = loopScopeSchemas("a", nodes, edges, { entitySchemas });
        expect(single.loop).toBeDefined();
        expect(single.loops).toBeUndefined();
        expect(loopScopeSchemas("fl", nodes, edges, { entitySchemas })).toEqual({});
    });

    it("gives While levels the index only", () => {
        const whileNodes = [
            group("retry", { descriptor: whileDescriptor, data: { label: "Retry" } }),
            group("each", { parent: "retry" }),
            node("x", plainDescriptor, { parent: "each" }),
        ];
        const loops = loopScopeSchemas("x", whileNodes, [], { entitySchemas }).loops ?? {};
        expect(Object.keys(fieldsOf(loops.retry))).toEqual(["index"]);
        expect(Object.keys(fieldsOf(loops.each))).toEqual(["index", "item"]);
    });

    it("offers loops.<containerId> condition paths for every enclosing loop while nested", () => {
        const options = conditionFieldOptions("c", nodes, edges, entitySchemas);
        const loopsOptions = new Map(options.filter((o) => o.group === "loops").map((o) => [o.path, o.fieldType]));
        expect(loopsOptions.get("loops.outer.item")).toBe("document");
        expect(loopsOptions.get("loops.outer.item.customer")).toBe("string");
        expect(loopsOptions.get("loops.outer.index")).toBe("number");
        expect(loopsOptions.get("loops.inner.item.machine")).toBe("string");
        expect(loopsOptions.get("loops.inner.index")).toBe("number");
        expect(options.find((o) => o.path === "loop.item.machine")?.fieldType).toBe("string");

        expect(conditionFieldOptions("a", nodes, edges, entitySchemas).some((o) => o.group === "loops")).toBe(false);
    });

    // The engine evaluates a While's conditions in the While's OWN iteration
    // scope (WhileNode → createChildContext): `loop` is the While's `{ index }`
    // and `loops` holds the enclosing loops plus the While itself.
    const nestedWhile = [
        ...nodes,
        group("w", { descriptor: whileDescriptor, parent: "outer", data: { label: "Retry" } }),
        node("wc", plainDescriptor, { parent: "w" }),
    ];
    const pathsOf = (options: ReturnType<typeof conditionFieldOptions>, groupName: string): Array<[string, string | undefined]> =>
        options.filter((o) => o.group === groupName).map((o) => [o.path, o.fieldType]);

    it("offers a nested While's conditions its own iteration scope, the enclosing loops via `loops`", () => {
        const options = conditionFieldOptions("w", nestedWhile, edges, entitySchemas);
        // `loop` is the While itself: index only, never the outer item.
        expect(pathsOf(options, "loop")).toEqual([["loop.index", "number"]]);
        const loopsPaths = new Map(pathsOf(options, "loops"));
        expect(loopsPaths.get("loops.outer.item.customer")).toBe("string");
        expect(loopsPaths.get("loops.outer.index")).toBe("number");
        expect(loopsPaths.get("loops.w.index")).toBe("number");
        expect(loopsPaths.has("loops.w.item")).toBe(false);
        expect([...loopsPaths.keys()].at(-1)).toBe("loops.w.index");
    });

    it("offers a top-level While's conditions its own `loop.index` and no `loops`", () => {
        const options = conditionFieldOptions("w", [node("t", triggerDescriptor), group("w", { descriptor: whileDescriptor })], [edge("t", "w")]);
        expect(pathsOf(options, "loop")).toEqual([["loop.index", "number"]]);
        expect(pathsOf(options, "loops")).toEqual([]);
    });

    it("keeps the scope of a node inside the nested While (regression guard)", () => {
        const options = conditionFieldOptions("wc", nestedWhile, edges, entitySchemas);
        expect(pathsOf(options, "loop")).toEqual([["loop.index", "number"]]);
        expect(new Map(pathsOf(options, "loops")).get("loops.outer.item.customer")).toBe("string");
    });
});
