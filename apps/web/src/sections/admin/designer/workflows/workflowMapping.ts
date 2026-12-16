import type { Connection, Edge, Node } from 'reactflow';
import type { IField, ISchema, IWorkflow, IWorkflowEdge, IWorkflowNode } from 'herp-types';
import { WORKFLOW_DEFAULT_BRANCH, WORKFLOW_MAX_CONTAINER_DEPTH, parseContentType } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowNodeData, WorkflowPlaceholderData } from './workflowTypes';
import { nodeTypeBehavior } from './nodeTypeBehaviors';

/**
 * @file Pure mapping + validation helpers between the persisted `IWorkflow`
 * config shape (nodes/edges with named branches) and the ReactFlow canvas
 * model, incl. nested loop containers: parents-first ordering, container
 * sizing and per-level layering, drop resolution into / out of / between
 * loop levels with the engine's nesting limit (plus the history key of a drag
 * gesture), and the structural checks the engine's save gate applies. No
 * React, no Jotai — fully unit-testable (see workflowMapping.spec,
 * workflowNesting.spec and WorkflowDesignerContext.spec).
 */

/** The single ReactFlow node type every regular workflow node renders as. */
export const WORKFLOW_NODE_TYPE = 'workflowNode';

/** Loop containers (forEach/while) render as a group node children can be
 *  placed into (`IWorkflowNode.parent`). */
export const WORKFLOW_GROUP_NODE_TYPE = 'workflowGroup';

/** Decorative comment boxes render behind the regular nodes. */
export const WORKFLOW_COMMENT_NODE_TYPE = 'workflowComment';

/** Initial canvas size of a freshly placed comment box. */
export const COMMENT_DEFAULT_WIDTH = 360;
export const COMMENT_DEFAULT_HEIGHT = 220;

/** Comment boxes stay behind the regular nodes UNCONDITIONALLY: ReactFlow
 *  adds +1000 to a SELECTED node's zIndex (elevateNodesOnSelect), so a
 *  plain -1 would jump in front of everything while selected/dragged —
 *  -1001 keeps even the selected box below unselected nodes (z 0). */
export const COMMENT_NODE_Z_INDEX = -1001;

/** The ReactFlow edge type (renders via EdgeLine). */
export const WORKFLOW_EDGE_TYPE = 'edgeLine';

/** Initial canvas size of a freshly placed loop container. Containers are
 *  manually resizable (NodeResizer, size persisted on the workflow node);
 *  persisted child positions keep growing the box on load
 *  (see containerDimensions / fitContainerSizes). */
export const GROUP_DEFAULT_WIDTH = 480;
export const GROUP_DEFAULT_HEIGHT = 280;

/** Free space kept right of / below the outermost child. */
const GROUP_CHILD_MARGIN_X = 260;
const GROUP_CHILD_MARGIN_Y = 140;

/** Free space kept right of / below a NESTED container (its own size is
 *  known, unlike a regular node's). */
const GROUP_NESTED_CHILD_MARGIN = 40;

/** Gap between a loop and a node moved out of it ("Move out of loop"). */
const LEAVE_CONTAINER_GAP_X = 60;

// Placement refusals inside loop containers — the designer-side mirror of
// the engine's container-graph save gate (WorkflowConfigService). Shown as
// drop hints and as error chips on nodes that violate them.
export const LOOP_NESTING_LIMIT_REASON = `Loops can be nested at most ${WORKFLOW_MAX_CONTAINER_DEPTH} levels deep`;
export const LOOP_SUSPENDING_REASON = 'This node pauses the workflow and cannot run inside a loop';
export const LOOP_TRIGGER_REASON = 'Triggers cannot be placed inside a loop';
export const LOOP_COMMENT_REASON = 'Comments cannot be placed inside a loop';
export const LOOP_PARENT_NOT_CONTAINER_REASON = 'Only loops can contain nodes';

/** Padding a dropped child keeps from the container's label row / left edge. */
export const GROUP_CHILD_MIN_X = 16;
export const GROUP_CHILD_MIN_Y = 48;

/** Shared wire constant (herp-types) — re-exported as the designer's import
 *  site. Per-node-type behavior lives in nodeTypeBehaviors.ts; the id
 *  constants themselves come from the shared WORKFLOW_NODE_TYPES registry. */
export const DEFAULT_BRANCH = WORKFLOW_DEFAULT_BRANCH;

/** The bundle/entity a `Content__<bundle>__<entity>` reference field points
 *  at — the key into the entity-schema map. Undefined for non-content
 *  references (config types etc.). */
export function contentReferenceBinding(field: IField): { bundle: string; entity: string } | undefined {
    const type = (field as IField & { reference?: { type?: string } }).reference?.type;
    if (typeof type !== 'string') return undefined;
    return parseContentType(type);
}

/**
 * A stored input value that is EXACTLY one `{{context(...)}}` pill: its
 * context key and path. Mixed templates ("x {{...}} y") or computed
 * expressions yield undefined — only a pure binding can drive design-time
 * schema derivation (e.g. the loop item's element schema).
 */
export function parseSingleContextExpression(value: unknown): { contextKey: string; path: string } | undefined {
    if (typeof value !== 'string') return undefined;
    const match = /^\s*\{\{context\(([^)]*)\)\}\}\s*$/.exec(value);
    if (!match) return undefined;
    // Mirrors the herp-expressions parser: params split by ";" (fallback
    // etc.), the context selector by the FIRST ":".
    const selector = match[1].split(';')[0] ?? '';
    const colon = selector.indexOf(':');
    const contextKey = (colon >= 0 ? selector.slice(0, colon) : selector).trim();
    const path = (colon >= 0 ? selector.slice(colon + 1) : '').trim();
    if (!contextKey) return undefined;
    return { contextKey, path };
}

/**
 * The field a context path points at inside a published designer schema —
 * walks document `fields` and multiple `items` ("list/items" → the items
 * field of the `list` node's output). Path segments use "/" or "."
 * (the runtime resolver normalizes both). Undefined on any miss.
 */
export function fieldAtContextPath(schema: ISchema, path: string): IField | undefined {
    const segments = path
        .replace(/^\.?\//, '')
        .split(/[/.]/)
        .map((segment) => segment.trim())
        .filter((segment) => segment.length > 0);
    let currentSchema: ISchema | undefined = schema;
    let current: IField | undefined;
    for (const segment of segments) {
        if (!currentSchema) return undefined;
        current = currentSchema[segment] as IField | undefined;
        if (!current) return undefined;
        const fields = (current as IField & { fields?: ISchema }).fields;
        currentSchema = fields && typeof fields === 'object' ? fields : undefined;
    }
    return current;
}

/** Element field of a LIST-typed field (multiple → its items), undefined for
 *  anything else — the design-time type of `loop.item`. */
export function elementFieldOf(source: IField | undefined): IField | undefined {
    if (!source || source.fieldType !== 'multiple') return undefined;
    const items = (source as IField & { items?: IField }).items;
    return items && typeof items === 'object' ? items : undefined;
}

/**
 * Resolve a descriptor's canvas summary templates against the LIVE node
 * values. Tokens: `{config.<key>}` / `{inputs.<key>}`. Rules per line:
 *   - every token empty/absent → line dropped,
 *   - expression values (`{{...}}`) render as `…` (dynamic),
 *   - non-primitive values render as `…` too (objects have no short form).
 */
export function nodeSummaryLines(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    const templates = node.data.descriptor.summary ?? [];
    const lines: string[] = [];
    for (const rawTemplate of templates) {
        let hasValue = false;
        // `{inputKeys}`: the freeform input KEY list (e.g. a Variables node
        // showing which vars it sets) — key names are design-time data, so
        // they render literally even when the values are expressions.
        const template = rawTemplate.replace(/\{inputKeys\}/g, () => {
            const keys = Object.keys(node.data.inputs);
            if (keys.length === 0) return '';
            hasValue = true;
            return keys.join(', ');
        });
        const line = template.replace(/\{(config|inputs)\.([^}]+)\}/g, (_all: string, area: string, key: string) => {
            const source = area === 'config' ? node.data.config : node.data.inputs;
            const value = (source as Record<string, unknown>)[key];
            if (value === undefined || value === null || value === '') return '';
            hasValue = true;
            if (typeof value === 'string') return value.includes('{{') ? '…' : value;
            if (typeof value === 'number' || typeof value === 'boolean') return String(value);
            return '…';
        });
        if (hasValue) lines.push(line.trim());
    }
    return lines;
}

/**
 * The plain-name entity binding of a node's config (`bundle` + `entity`),
 * undefined when either is absent or an expression — only design-time
 * checkable bindings can drive schema lookups (pill picker expansion).
 */
export function entityBindingOf(node: Pick<Node<WorkflowNodeData>, 'data'>): { bundle: string; entity: string } | undefined {
    const config = node.data.config as { bundle?: unknown; entity?: unknown };
    const bundle = typeof config.bundle === 'string' ? config.bundle.trim() : '';
    const entity = typeof config.entity === 'string' ? config.entity.trim() : '';
    if (!bundle || !entity || bundle.includes('{{') || entity.includes('{{')) return undefined;
    return { bundle, entity };
}

const META_KEYS = ['_hid', 'bundle', 'name', 'label', 'description', 'icon', 'debug', 'disabled', 'cancellable', 'concurrency', 'priority', 'timeout', 'runAs'] as const;

// ── IWorkflow → ReactFlow ────────────────────────────────────────────

/** Placeholder descriptor for nodes whose type is not (or no longer)
 *  registered — the canvas renders them with an error instead of crashing. */
function unknownDescriptor(nodeType: string): INodeTypeDescriptor {
    return {
        id: nodeType,
        group: 'utility',
        label: nodeType,
        branches: [DEFAULT_BRANCH],
        trigger: false,
        freeformInputs: true,
        compensable: false,
        container: false,
        unknown: true,
    };
}

/**
 * Environment requirements of a node type that the current workflow meta does
 * not satisfy. Each `requires` entry of the form `workflow.<key>` is unmet
 * while `meta[<key>]` is undefined/null/empty string; entries with other
 * prefixes are ignored (reserved for future requirement scopes). The designer
 * shows these as error chips — the runtime keeps enforcing its own guards.
 */
/**
 * Design-time node values may hold `{{...}}` expressions in ANY field type
 * (a date input carrying `{{date(now+7d)}}` is perfectly valid). For the
 * designer's completeness check an expression counts as "filled" and its
 * field is excluded from the typed Yup validation — the engine resolves and
 * the api validates the real value at runtime.
 */
export function withoutExpressionValues(
    schema: ISchema,
    values: Record<string, unknown>,
): { schema: ISchema; values: Record<string, unknown> } {
    const isExpression = (value: unknown): boolean => typeof value === 'string' && value.includes('{{');
    const outSchema: ISchema = {};
    for (const [key, field] of Object.entries(schema)) {
        if (!isExpression(values[key])) outSchema[key] = field;
    }
    const outValues: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
        if (!isExpression(value)) outValues[key] = value;
    }
    return { schema: outSchema, values: outValues };
}

export function requirementErrors(descriptor: INodeTypeDescriptor, meta: Partial<IWorkflow>): string[] {
    const errors: string[] = [];
    for (const requirement of descriptor.requires ?? []) {
        if (!requirement.startsWith('workflow.')) continue;
        const key = requirement.slice('workflow.'.length);
        const value = (meta as Record<string, unknown>)[key];
        if (value === undefined || value === null || value === '') {
            errors.push(`Requires workflow setting "${key}"`);
        }
    }
    return errors;
}

/** Build the canonical ReactFlow edge for a workflow edge. */
export function rfEdge(from: string, branch: string, to: string): Edge {
    return {
        id: `${from}__${branch}__${to}`,
        source: from,
        sourceHandle: branch,
        target: to,
        type: WORKFLOW_EDGE_TYPE,
    };
}

/** The ReactFlow node type a descriptor renders as. */
export function rfNodeType(descriptor: INodeTypeDescriptor): string {
    if (descriptor.container === true) return WORKFLOW_GROUP_NODE_TYPE;
    if (descriptor.decorative === true) return WORKFLOW_COMMENT_NODE_TYPE;
    return WORKFLOW_NODE_TYPE;
}

/** Canvas size of a loop container so every child (positions are relative to
 *  the container) fits inside. Nested containers count with their own size,
 *  regular nodes with a fixed margin. */
export function containerDimensions(
    children: Array<Pick<Node, 'position'> & Partial<Pick<Node, 'type' | 'style'>>>,
): { width: number; height: number } {
    let width = GROUP_DEFAULT_WIDTH;
    let height = GROUP_DEFAULT_HEIGHT;
    for (const child of children) {
        if (child.type === WORKFLOW_GROUP_NODE_TYPE) {
            width = Math.max(width, child.position.x + numericStyle(child.style?.width, GROUP_DEFAULT_WIDTH) + GROUP_NESTED_CHILD_MARGIN);
            height = Math.max(height, child.position.y + numericStyle(child.style?.height, GROUP_DEFAULT_HEIGHT) + GROUP_NESTED_CHILD_MARGIN);
            continue;
        }
        width = Math.max(width, child.position.x + GROUP_CHILD_MARGIN_X);
        height = Math.max(height, child.position.y + GROUP_CHILD_MARGIN_Y);
    }
    return { width, height };
}

/**
 * The persisted parents with broken chains removed: a `parent` pointing at
 * a missing node, and the first node (in config order) that closes a parent
 * cycle, render on the top level with an error — ReactFlow would otherwise
 * crash ("Parent node not found") or recurse endlessly. The engine's save
 * gate refuses both, so they only come from hand-edited ymls.
 */
function resolvedParents(configNodes: IWorkflowNode[]): { parentOf: Map<string, string | undefined>; errors: Map<string, string> } {
    const ids = new Set(configNodes.map((node) => node.id));
    const parentOf = new Map<string, string | undefined>(configNodes.map((node) => [node.id, node.parent]));
    const errors = new Map<string, string>();
    for (const node of configNodes) {
        if (node.parent !== undefined && !ids.has(node.parent)) {
            parentOf.set(node.id, undefined);
            errors.set(node.id, `Unknown loop container "${node.parent}" — shown on the top level`);
        }
    }
    for (const node of configNodes) {
        const seen = new Set<string>();
        for (let current = parentOf.get(node.id); current !== undefined; current = parentOf.get(current)) {
            if (current === node.id) {
                parentOf.set(node.id, undefined);
                errors.set(node.id, 'Loop containers form a cycle — shown on the top level');
                break;
            }
            if (seen.has(current)) break;
            seen.add(current);
        }
    }
    return { parentOf, errors };
}

export function toReactFlow(
    workflow: IWorkflow,
    descriptors: Map<string, INodeTypeDescriptor>,
): { nodes: Node<WorkflowNodeData>[]; edges: Edge[] } {
    const configNodes = workflow.nodes ?? [];
    const parents = resolvedParents(configNodes);
    const mapped = configNodes.map((node): Node<WorkflowNodeData> => {
        const descriptor = descriptors.get(node.nodeType);
        const data: WorkflowNodeData = {
            descriptor: descriptor ?? unknownDescriptor(node.nodeType),
            config: node.config ?? {},
            inputs: node.inputs ?? {},
        };
        if (node.label !== undefined) data.label = node.label;
        if (node.comment !== undefined) data.comment = node.comment;
        const errors: string[] = [];
        if (!descriptor) {
            data.touched = true;
            errors.push(`Unknown node type "${node.nodeType}"`);
        }
        // Durable flag: revalidation re-derives the chip from it (see
        // WorkflowDesignerContext.validateNodeData).
        const parentError = parents.errors.get(node.id);
        if (parentError) {
            data.parentError = parentError;
            errors.push(parentError);
        }
        // Unmet environment requirements show right after loading a persisted
        // workflow — not only once the node is touched.
        errors.push(...requirementErrors(data.descriptor, workflow));
        if (errors.length > 0) data.errors = errors;
        const rf: Node<WorkflowNodeData> = {
            id: node.id,
            type: rfNodeType(data.descriptor),
            // Child positions are RELATIVE to their container (ReactFlow
            // semantics, persisted 1:1 — the engine ignores positions).
            position: { x: node.position?.x ?? 0, y: node.position?.y ?? 0 },
            data,
        };
        // No `extent: 'parent'`: a child dragged out of its loop is moved to
        // the level it lands on (resolveContainerDrop) instead of being
        // trapped inside the box.
        const parent = parents.parentOf.get(node.id);
        if (parent !== undefined) rf.parentNode = parent;
        if (rf.type === WORKFLOW_GROUP_NODE_TYPE) {
            rf.style = {
                width: typeof node.width === 'number' ? node.width : GROUP_DEFAULT_WIDTH,
                height: typeof node.height === 'number' ? node.height : GROUP_DEFAULT_HEIGHT,
            };
        }
        if (rf.type === WORKFLOW_COMMENT_NODE_TYPE) {
            // Behind every regular node/container; clicking an enclosed node
            // hits the node, clicking free comment area hits the comment.
            rf.zIndex = COMMENT_NODE_Z_INDEX;
            rf.style = {
                width: typeof node.width === 'number' ? node.width : COMMENT_DEFAULT_WIDTH,
                height: typeof node.height === 'number' ? node.height : COMMENT_DEFAULT_HEIGHT,
            };
        }
        return rf;
    });
    // ReactFlow requires every parent BEFORE its children in the array (at
    // any depth). Container sizes: the persisted (manually resized) size is
    // the floor, children outside it still grow the box on load — innermost
    // first, so an outer box fits its grown inner boxes.
    const nodes = fitContainerSizes(orderParentsFirst(mapped));
    const edges = (workflow.edges ?? []).map((edge) => rfEdge(edge.from, edge.fromBranch ?? DEFAULT_BRANCH, edge.to));
    return { nodes, edges };
}

// ── ReactFlow → IWorkflow ────────────────────────────────────────────

export function fromReactFlow(
    nodes: Node<WorkflowNodeData>[],
    edges: Edge[],
    meta: Partial<IWorkflow>,
): IWorkflow {
    const workflow: IWorkflow = {
        _hid: meta._hid ?? '',
        type: 'workflow',
        bundle: meta.bundle ?? '',
        name: meta.name ?? '',
        label: meta.label ?? '',
    };
    if (meta.description !== undefined) workflow.description = meta.description;
    if (meta.icon !== undefined) workflow.icon = meta.icon;
    if (meta.disabled !== undefined) workflow.disabled = meta.disabled;
    if (meta.debug !== undefined) workflow.debug = meta.debug;
    if (meta.cancellable !== undefined) workflow.cancellable = meta.cancellable;
    if (meta.concurrency !== undefined) workflow.concurrency = meta.concurrency;
    if (meta.priority !== undefined) workflow.priority = meta.priority;
    if (meta.timeout !== undefined) workflow.timeout = meta.timeout;
    if (meta.runAs !== undefined) workflow.runAs = meta.runAs;

    workflow.nodes = nodes.map((node): IWorkflowNode => {
        const out: IWorkflowNode = {
            id: node.id,
            nodeType: node.data.descriptor.id,
            position: {
                x: Math.round(node.position.x),
                y: Math.round(node.position.y),
            },
        };
        if (node.data.label !== undefined) out.label = node.data.label;
        if (typeof node.data.comment === 'string' && node.data.comment.trim().length > 0) {
            out.comment = node.data.comment;
        }
        if (Object.keys(node.data.config).length > 0) out.config = node.data.config;
        if (Object.keys(node.data.inputs).length > 0) out.inputs = node.data.inputs;
        if (node.parentNode !== undefined) out.parent = node.parentNode;
        // Containers and comment boxes persist their canvas size (manually
        // resizable).
        if (node.type === WORKFLOW_GROUP_NODE_TYPE) {
            const width = numericStyle(node.style?.width, GROUP_DEFAULT_WIDTH);
            const height = numericStyle(node.style?.height, GROUP_DEFAULT_HEIGHT);
            out.width = Math.round(width);
            out.height = Math.round(height);
        }
        if (node.type === WORKFLOW_COMMENT_NODE_TYPE) {
            out.width = Math.round(numericStyle(node.style?.width, COMMENT_DEFAULT_WIDTH));
            out.height = Math.round(numericStyle(node.style?.height, COMMENT_DEFAULT_HEIGHT));
        }
        return out;
    });

    workflow.edges = edges.map((edge): IWorkflowEdge => {
        const branch = edge.sourceHandle ?? DEFAULT_BRANCH;
        return {
            from: edge.source,
            ...(branch !== DEFAULT_BRANCH ? { fromBranch: branch } : {}),
            to: edge.target,
        };
    });

    return workflow;
}

/** Pick the workflow-level settings (everything except nodes/edges/type)
 *  from a loaded workflow — the designer's `meta` state. */
export function extractWorkflowMeta(workflow: IWorkflow): Partial<IWorkflow> {
    const meta: Partial<IWorkflow> = {};
    for (const key of META_KEYS) {
        const value = workflow[key];
        if (value !== undefined) (meta as Record<string, unknown>)[key] = value;
    }
    return meta;
}

// ── Branch handles ───────────────────────────────────────────────────

/**
 * The output branch handles a node exposes on the canvas. Node types with a
 * `configBranches` behavior derive them from their LIVE config (Switch cases,
 * Ask-user buttons — shared herp-types derivations); a descriptor explicitly
 * declaring NO branches (End node) gets none — everything else uses the
 * declared list.
 */
export function branchesOf(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    const { descriptor, config } = node.data;
    const derived = nodeTypeBehavior(descriptor.id).configBranches?.(config);
    if (derived) return derived;
    // Terminal nodes declare an EMPTY branch list — no source handles. The
    // fallback below only guards descriptors that never declared any.
    if (Array.isArray(descriptor.branches) && descriptor.branches.length === 0) return [];
    return descriptor.branches.length > 0 ? descriptor.branches : [DEFAULT_BRANCH];
}

/**
 * Drop edges that leave `node` on a branch the node no longer exposes
 * (e.g. after a switch case was removed or renamed). Such edges have no
 * matching source handle: ReactFlow cannot render them, the user cannot
 * select or delete them, but `fromReactFlow` would still persist them.
 * Returns the input array unchanged (same reference) when nothing is
 * orphaned, so callers can cheaply detect "no change".
 */
export function pruneOrphanedNodeEdges(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, edges: Edge[]): Edge[] {
    const branches = branchesOf(node);
    const pruned = edges.filter((edge) =>
        edge.source !== node.id || branches.includes(edge.sourceHandle ?? DEFAULT_BRANCH));
    return pruned.length === edges.length ? edges : pruned;
}

// ── Connection validation ────────────────────────────────────────────

export interface ConnectionVerdict {
    valid: boolean;
    reason?: string;
}

/** True when adding `from → to` on top of `edges` closes a cycle — i.e.
 *  `from` is already reachable from `to`. */
function createsCycle(from: string, to: string, edges: Array<Pick<Edge, 'source' | 'target'>>): boolean {
    const outgoing = new Map<string, string[]>();
    for (const edge of edges) {
        const list = outgoing.get(edge.source) ?? [];
        list.push(edge.target);
        outgoing.set(edge.source, list);
    }
    const stack: string[] = [to];
    const visited = new Set<string>();
    while (stack.length > 0) {
        const current = stack.pop() as string;
        if (current === from) return true;
        if (visited.has(current)) continue;
        visited.add(current);
        for (const next of outgoing.get(current) ?? []) stack.push(next);
    }
    return false;
}

export function isValidConnection(
    connection: Pick<Connection, 'source' | 'target' | 'sourceHandle'>,
    nodes: Node<WorkflowNodeData>[],
    edges: Edge[],
): ConnectionVerdict {
    const { source, target } = connection;
    if (!source || !target) {
        return { valid: false, reason: 'A connection needs a source and a target' };
    }
    if (source === target) {
        return { valid: false, reason: 'A node cannot connect to itself' };
    }
    const sourceNode = nodes.find((n) => n.id === source);
    const targetNode = nodes.find((n) => n.id === target);
    if (!sourceNode || !targetNode) {
        return { valid: false, reason: 'Unknown source or target node' };
    }
    if (targetNode.data.descriptor.trigger) {
        return { valid: false, reason: 'Trigger nodes cannot have incoming connections' };
    }
    if (sourceNode.data.descriptor.decorative === true || targetNode.data.descriptor.decorative === true) {
        return { valid: false, reason: 'Comment nodes take no connections' };
    }
    // Container gate (mirrors the backend validation): an edge lives on ONE
    // level — either both ends are top-level or both are children of the
    // SAME container. Containers themselves connect normally on the top level.
    if ((sourceNode.parentNode ?? null) !== (targetNode.parentNode ?? null)) {
        return { valid: false, reason: 'Connections cannot cross a loop container boundary' };
    }
    const branch = connection.sourceHandle ?? DEFAULT_BRANCH;
    if (!branchesOf(sourceNode).includes(branch)) {
        return { valid: false, reason: `The source node has no "${branch}" branch` };
    }
    const duplicate = edges.some((edge) =>
        edge.source === source
        && (edge.sourceHandle ?? DEFAULT_BRANCH) === branch
        && edge.target === target);
    if (duplicate) {
        return { valid: false, reason: 'This connection already exists' };
    }
    if (createsCycle(source, target, edges)) {
        return { valid: false, reason: 'This connection would create a cycle' };
    }
    return { valid: true };
}

// ── Graph queries ────────────────────────────────────────────────────

/** All transitive predecessors of `nodeId` (excluding the node itself),
 *  ORDERED by edge distance ascending — the direct predecessor comes first.
 *  Cycle-safe via a visited set (backward BFS). */
export function upstreamNodeIdsOrdered(nodeId: string, edges: Array<Pick<Edge, 'source' | 'target'>>): string[] {
    const incoming = new Map<string, string[]>();
    for (const edge of edges) {
        const list = incoming.get(edge.target) ?? [];
        list.push(edge.source);
        incoming.set(edge.target, list);
    }
    const result: string[] = [];
    const seen = new Set<string>([nodeId]);
    let frontier: string[] = incoming.get(nodeId) ?? [];
    while (frontier.length > 0) {
        const next: string[] = [];
        for (const current of frontier) {
            if (seen.has(current)) continue;
            seen.add(current);
            result.push(current);
            next.push(...(incoming.get(current) ?? []));
        }
        frontier = next;
    }
    return result;
}

/** All transitive predecessors of `nodeId` (excluding the node itself).
 *  Cycle-safe via a visited set. */
export function upstreamNodeIds(nodeId: string, edges: Array<Pick<Edge, 'source' | 'target'>>): Set<string> {
    return new Set(upstreamNodeIdsOrdered(nodeId, edges));
}

/**
 * Upstream analysis respecting loop containers, ORDERED by distance: a
 * container CHILD sees its sibling predecessors (sibling edges only, nearest
 * first) PLUS everything upstream of its container on the container's own
 * level — and so on up to the top level for nested loops. That is exactly
 * the data its runtime child scope can read (every iteration scope overlays
 * its parent scope). The containers themselves are NOT included (their
 * outputs publish only after they complete). Top-level nodes use the plain
 * ordered walk.
 */
export function upstreamNodesByDistance(
    nodeId: string,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
): string[] {
    const parentOf = new Map(nodes.map((n) => [n.id, n.parentNode]));
    const result: string[] = [];
    const included = new Set<string>([nodeId]);
    const walked = new Set<string>();
    // One level per pass: the node's siblings, then its container's siblings, …
    for (let current: string | undefined = nodeId; current !== undefined && !walked.has(current); current = parentOf.get(current)) {
        walked.add(current);
        const level = parentOf.get(current);
        let levelEdges = edges;
        if (level !== undefined) {
            const siblings = new Set(nodes.filter((n) => n.parentNode === level).map((n) => n.id));
            levelEdges = edges.filter((edge) => siblings.has(edge.source) && siblings.has(edge.target));
        }
        for (const id of upstreamNodeIdsOrdered(current, levelEdges)) {
            if (included.has(id)) continue;
            included.add(id);
            result.push(id);
        }
    }
    return result;
}

/** Set view of `upstreamNodesByDistance` — for membership checks. */
export function upstreamNodeIdsScoped(
    nodeId: string,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
): Set<string> {
    return new Set(upstreamNodesByDistance(nodeId, nodes, edges));
}

/** Union of the input keys of all UPSTREAM Variables nodes — the `vars.*`
 *  keys readable at a node (first assignment wins; key-level twin of
 *  WorkflowContextPublisher's `vars` schema publishing). */
export function upstreamVariablesKeys(
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'data'>>,
    upstream: Set<string>,
): string[] {
    const keys: string[] = [];
    for (const node of nodes) {
        if (!upstream.has(node.id)) continue;
        if (!nodeTypeBehavior(node.data.descriptor.id).publishesVars) continue;
        for (const key of Object.keys(node.data.inputs)) {
            if (!keys.includes(key)) keys.push(key);
        }
    }
    return keys;
}

// ── Nested containers ────────────────────────────────────────────────

function numericStyle(value: number | string | undefined, fallback: number): number {
    return typeof value === 'number' ? value : fallback;
}

/** Parent chain walk over a prebuilt id → parent map (see
 *  enclosingContainerIds). */
function parentChain(nodeId: string, parentOf: ReadonlyMap<string, string | undefined>): string[] {
    const chain: string[] = [];
    const seen = new Set<string>([nodeId]);
    for (let current = parentOf.get(nodeId); current !== undefined && parentOf.has(current) && !seen.has(current); current = parentOf.get(current)) {
        seen.add(current);
        chain.unshift(current);
    }
    return chain;
}

/** The nodes enclosing `nodeId`, OUTERMOST first (the node itself
 *  excluded). Cycle-safe; a parent missing from `nodes` ends the chain. */
export function enclosingContainerIds(nodeId: string, nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>): string[] {
    return parentChain(nodeId, new Map(nodes.map((n) => [n.id, n.parentNode])));
}

/** Nesting level of a loop container: a top-level container is level 1
 *  (the engine's WORKFLOW_MAX_CONTAINER_DEPTH counts the same way). */
export function containerLevel(containerId: string, nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>): number {
    return enclosingContainerIds(containerId, nodes).length + 1;
}

/** Number of enclosing containers per node id (0 on the top level). */
function nestingLevels(nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>): Map<string, number> {
    const parentOf = new Map(nodes.map((n) => [n.id, n.parentNode]));
    const levels = new Map<string, number>();
    for (const node of nodes) levels.set(node.id, parentChain(node.id, parentOf).length);
    return levels;
}

/** Every node inside `nodeId`, at any depth. */
export function descendantIds(nodeId: string, nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>): Set<string> {
    const childrenOf = new Map<string, string[]>();
    for (const node of nodes) {
        if (node.parentNode === undefined) continue;
        childrenOf.set(node.parentNode, [...(childrenOf.get(node.parentNode) ?? []), node.id]);
    }
    const out = new Set<string>();
    const stack = [...(childrenOf.get(nodeId) ?? [])];
    while (stack.length > 0) {
        const id = stack.pop() as string;
        if (out.has(id) || id === nodeId) continue;
        out.add(id);
        stack.push(...(childrenOf.get(id) ?? []));
    }
    return out;
}

/** How many container levels a container brings along: 1 for itself plus
 *  its deepest chain of nested containers. */
export function containerSubtreeLevels(containerId: string, nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode' | 'type'>>): number {
    const seen = new Set<string>([containerId]);
    const walk = (id: string): number => {
        let deepest = 0;
        for (const child of nodes) {
            if (child.parentNode !== id || child.type !== WORKFLOW_GROUP_NODE_TYPE || seen.has(child.id)) continue;
            seen.add(child.id);
            deepest = Math.max(deepest, walk(child.id));
        }
        return 1 + deepest;
    };
    return walk(containerId);
}

/** Absolute canvas position of a node: its (parent-relative) position plus
 *  the positions of every enclosing container. */
export function absolutePosition(
    node: Pick<Node, 'id' | 'parentNode' | 'position'>,
    nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode' | 'position'>>,
): { x: number; y: number } {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let x = node.position.x;
    let y = node.position.y;
    const seen = new Set<string>([node.id]);
    for (let current = node.parentNode !== undefined ? byId.get(node.parentNode) : undefined; current && !seen.has(current.id);
        current = current.parentNode !== undefined ? byId.get(current.parentNode) : undefined) {
        seen.add(current.id);
        x += current.position.x;
        y += current.position.y;
    }
    return { x, y };
}

/** Stable reorder so every parent precedes its children at any depth
 *  (ReactFlow requirement: rendering order, absolute positions and the
 *  delete cascade of a container's children rely on it). Same reference
 *  when the order already holds. */
export function orderParentsFirst<T extends Pick<Node, 'id' | 'parentNode'>>(nodes: T[]): T[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const out: T[] = [];
    const placed = new Set<string>();
    const place = (node: T, path: Set<string>): void => {
        if (placed.has(node.id) || path.has(node.id)) return;
        const parent = node.parentNode !== undefined ? byId.get(node.parentNode) : undefined;
        if (parent) place(parent, new Set([...path, node.id]));
        if (placed.has(node.id)) return;
        placed.add(node.id);
        out.push(node);
    };
    for (const node of nodes) place(node, new Set());
    return out.every((node, index) => node === nodes[index]) ? nodes : out;
}

/** Grow every container so its children fit (never shrinks — a manual
 *  resize is the floor), INNERMOST first so outer boxes fit the grown inner
 *  ones. Same reference when nothing grows. */
export function fitContainerSizes<T extends Node>(nodes: T[]): T[] {
    const groups = nodes.filter((n) => n.type === WORKFLOW_GROUP_NODE_TYPE);
    if (groups.length === 0) return nodes;
    const levels = nestingLevels(nodes);
    const deepestFirst = [...groups].sort((a, b) => (levels.get(b.id) ?? 0) - (levels.get(a.id) ?? 0));
    const current = new Map(nodes.map((n) => [n.id, n]));
    let changed = false;
    for (const group of deepestFirst) {
        const self = current.get(group.id) ?? group;
        const children = nodes.filter((n) => n.parentNode === group.id).map((n) => current.get(n.id) ?? n);
        const fit = containerDimensions(children);
        const width = Math.max(numericStyle(self.style?.width, GROUP_DEFAULT_WIDTH), fit.width);
        const height = Math.max(numericStyle(self.style?.height, GROUP_DEFAULT_HEIGHT), fit.height);
        if (self.style?.width === width && self.style?.height === height) continue;
        current.set(group.id, { ...self, style: { ...self.style, width, height } });
        changed = true;
    }
    return changed ? nodes.map((n) => current.get(n.id) ?? n) : nodes;
}

/**
 * Why a node of `descriptor` may not be placed into `containerId` — the
 * engine's save gate, checked before the user commits: no triggers or
 * comments inside loops, no node that can only complete by suspending the
 * job (loop bodies never suspend), and at most WORKFLOW_MAX_CONTAINER_DEPTH
 * container levels. `addedLevels` is how many container levels the placed
 * node brings along (0 for a regular node, 1 for a new container, the
 * subtree depth for a container moved with its nested loops).
 */
export function placementRefusal(
    descriptor: Pick<INodeTypeDescriptor, 'trigger' | 'decorative' | 'alwaysSuspends'>,
    containerId: string,
    nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>,
    addedLevels: number,
): string | undefined {
    if (descriptor.trigger) return LOOP_TRIGGER_REASON;
    if (descriptor.decorative === true) return LOOP_COMMENT_REASON;
    if (descriptor.alwaysSuspends === true) return LOOP_SUSPENDING_REASON;
    if (addedLevels > 0 && containerLevel(containerId, nodes) + addedLevels > WORKFLOW_MAX_CONTAINER_DEPTH) {
        return LOOP_NESTING_LIMIT_REASON;
    }
    return undefined;
}

/** Node pickers inside a loop (empty-loop hint, edge-drop ghost) offer only
 *  types the container accepts — loops disappear at the nesting limit. */
export function canPlaceInContainer(
    descriptor: INodeTypeDescriptor,
    containerId: string,
    nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>,
): boolean {
    return placementRefusal(descriptor, containerId, nodes, descriptor.container === true ? 1 : 0) === undefined;
}

/** The outcome of dropping a dragged node (see resolveContainerDrop). */
export type ContainerDropResult =
    /** Stays on its level; `position` is clamped below the container's label row. */
    | { kind: 'stay'; position: { x: number; y: number } }
    /** Changes its level: into `parentId`, or to the top level (undefined);
     *  `position` is relative to the new parent. */
    | { kind: 'move'; parentId: string | undefined; position: { x: number; y: number } }
    /** Landed on a container it may not be placed in (see placementRefusal). */
    | { kind: 'refused'; containerId: string; reason: string };

/** The innermost container whose box contains the point (ties: the later
 *  one in the array, it renders on top). */
function innermostContainerAt(
    point: { x: number; y: number },
    nodes: Node<WorkflowNodeData>[],
    excluded: Set<string>,
): Node<WorkflowNodeData> | undefined {
    const levels = nestingLevels(nodes);
    let best: Node<WorkflowNodeData> | undefined;
    for (const candidate of nodes) {
        if (candidate.type !== WORKFLOW_GROUP_NODE_TYPE || excluded.has(candidate.id)) continue;
        const origin = absolutePosition(candidate, nodes);
        const width = numericStyle(candidate.style?.width, GROUP_DEFAULT_WIDTH);
        const height = numericStyle(candidate.style?.height, GROUP_DEFAULT_HEIGHT);
        const inside = point.x >= origin.x && point.x <= origin.x + width
            && point.y >= origin.y && point.y <= origin.y + height;
        if (!inside) continue;
        if (!best || (levels.get(candidate.id) ?? 0) >= (levels.get(best.id) ?? 0)) best = candidate;
    }
    return best;
}

/**
 * Drop resolution after a drag (and for palette drops, with a probe node):
 * the level a node lands on is the INNERMOST container under its center —
 * or the top level outside every container. Nodes move into a container,
 * between nesting levels and back out by dragging; the dragged node's own
 * descendants never count as a target. Comment boxes are never captured.
 * Placements the engine would refuse at save return `refused` with the
 * reason (the designer reverts the drag and shows the hint).
 */
export function resolveContainerDrop(node: Node<WorkflowNodeData>, nodes: Node<WorkflowNodeData>[]): ContainerDropResult {
    const clamp = (position: { x: number; y: number }) => ({
        x: Math.max(GROUP_CHILD_MIN_X, Math.round(position.x)),
        y: Math.max(GROUP_CHILD_MIN_Y, Math.round(position.y)),
    });
    const stay: ContainerDropResult = {
        kind: 'stay',
        position: node.parentNode !== undefined ? clamp(node.position) : node.position,
    };
    const descriptor = node.data.descriptor;
    if (descriptor.decorative === true) return stay;

    const absolute = node.positionAbsolute ?? absolutePosition(node, nodes);
    const center = { x: absolute.x + (node.width ?? 0) / 2, y: absolute.y + (node.height ?? 0) / 2 };
    const excluded = descendantIds(node.id, nodes);
    excluded.add(node.id);
    const target = innermostContainerAt(center, nodes, excluded);
    if (target?.id === node.parentNode) return stay;

    if (!target) {
        return { kind: 'move', parentId: undefined, position: { x: Math.round(absolute.x), y: Math.round(absolute.y) } };
    }
    const addedLevels = descriptor.container === true ? containerSubtreeLevels(node.id, nodes) : 0;
    const reason = placementRefusal(descriptor, target.id, nodes, addedLevels);
    if (reason) return { kind: 'refused', containerId: target.id, reason };
    const origin = absolutePosition(target, nodes);
    return { kind: 'move', parentId: target.id, position: clamp({ x: absolute.x - origin.x, y: absolute.y - origin.y }) };
}

/**
 * The node id a drag gesture's history entry is keyed by, so the drop's
 * level change (moveNodes) merges with the drag's own position changes into
 * ONE undo step. Those changes are keyed by their FIRST position change
 * (WorkflowDesignerContext's applyNodeChanges), and ReactFlow emits them in
 * drag-item order — node-array order, not grabbed-first; onNodeDragStop and
 * onSelectionDragStop hand over the drag items in that same order.
 */
export function dragGestureNodeId(dragged: ReadonlyArray<Pick<Node, 'id'>>, grabbed: Pick<Node, 'id'>): string {
    return (dragged[0] ?? grabbed).id;
}

/**
 * Target of the sidebar's "Move out of loop": one level up, right of the
 * loop the node leaves — skipping enclosing loops the node may not run in
 * either (e.g. a pausing node from a hand-edited yml goes to the top level).
 */
export function leaveContainerTarget(
    node: Node<WorkflowNodeData>,
    nodes: Node<WorkflowNodeData>[],
): { parentId: string | undefined; position: { x: number; y: number } } | undefined {
    if (node.parentNode === undefined) return undefined;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    let anchor = byId.get(node.parentNode);
    if (!anchor) return { parentId: undefined, position: node.position };
    const addedLevels = node.data.descriptor.container === true ? containerSubtreeLevels(node.id, nodes) : 0;
    const seen = new Set<string>([anchor.id]);
    let target = anchor.parentNode;
    while (target !== undefined && placementRefusal(node.data.descriptor, target, nodes, addedLevels) !== undefined) {
        const next = byId.get(target);
        if (!next || seen.has(next.id)) {
            target = undefined;
            break;
        }
        seen.add(next.id);
        anchor = next;
        target = anchor.parentNode;
    }
    return {
        parentId: target,
        position: {
            x: anchor.position.x + numericStyle(anchor.style?.width, GROUP_DEFAULT_WIDTH) + LEAVE_CONTAINER_GAP_X,
            y: anchor.position.y,
        },
    };
}

/**
 * Structural problems of the container graph per node id — the same rules
 * the engine's save gate enforces (non-loop parents, triggers / comments /
 * pausing nodes inside loops, nesting deeper than the limit). Normally the
 * designer never creates them; hand-edited ymls can. Shown as error chips
 * so the problem is visible before the save is refused.
 */
export function containerStructureErrors(
    nodes: ReadonlyArray<Pick<Node<WorkflowNodeData>, 'id' | 'type' | 'parentNode' | 'data'>>,
): Map<string, string[]> {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const errors = new Map<string, string[]>();
    const add = (id: string, reason: string): void => {
        errors.set(id, [...(errors.get(id) ?? []), reason]);
    };
    for (const node of nodes) {
        const parent = node.parentNode !== undefined ? byId.get(node.parentNode) : undefined;
        if (parent && parent.type !== WORKFLOW_GROUP_NODE_TYPE) {
            add(node.id, LOOP_PARENT_NOT_CONTAINER_REASON);
        } else if (parent) {
            const reason = placementRefusal(node.data.descriptor, parent.id, nodes, 0);
            if (reason) add(node.id, reason);
        }
        if (node.type === WORKFLOW_GROUP_NODE_TYPE && containerLevel(node.id, nodes) > WORKFLOW_MAX_CONTAINER_DEPTH) {
            add(node.id, LOOP_NESTING_LIMIT_REASON);
        }
    }
    return errors;
}

/** Render-time merge of {@link containerStructureErrors} into the nodes'
 *  `data.errors` (never stored — revalidation would wipe graph-derived
 *  errors). Clean nodes keep their identity. */
export function withContainerStructureErrors<T extends Node<WorkflowNodeData>>(nodes: T[]): T[] {
    const errors = containerStructureErrors(nodes);
    if (errors.size === 0) return nodes;
    return nodes.map((node) => {
        const extra = errors.get(node.id);
        if (!extra) return node;
        return { ...node, data: { ...node.data, errors: [...(node.data.errors ?? []), ...extra] } };
    });
}

/**
 * Per-level layering of nested containers. ReactFlow stacks a child at
 * least at its parent's z, siblings in array order — and renders every
 * edge in one z layer: a container body would swallow the clicks on its
 * children's edges, an inner container body those of the outer level.
 * Two layers per nesting level: nodes on level L sit at z 2L, the edges
 * between them at 2L − 1 (above their container's body, below their own
 * nodes — like top-level edges below top-level nodes). Top-level nodes keep
 * their own zIndex (comment boxes stay behind everything).
 */
export function withLevelZIndex<T extends Pick<Node, 'id' | 'parentNode' | 'zIndex'>>(nodes: T[]): T[] {
    const levels = nestingLevels(nodes);
    let changed = false;
    const out = nodes.map((node) => {
        const level = levels.get(node.id) ?? 0;
        if (level === 0 || node.zIndex === 2 * level) return node;
        changed = true;
        return { ...node, zIndex: 2 * level };
    });
    return changed ? out : nodes;
}

/** Edge half of {@link withLevelZIndex}: an edge lives on its source's
 *  level (edges never cross levels). */
export function withLevelEdgeZIndex(edges: Edge[], nodes: ReadonlyArray<Pick<Node, 'id' | 'parentNode'>>): Edge[] {
    const levels = nestingLevels(nodes);
    let changed = false;
    const out = edges.map((edge) => {
        const level = levels.get(edge.source) ?? levels.get(edge.target) ?? 0;
        if (level === 0 || edge.zIndex === 2 * level - 1) return edge;
        changed = true;
        return { ...edge, zIndex: 2 * level - 1 };
    });
    return changed ? out : edges;
}

/** Drop every edge that would cross a container boundary after a reparenting
 *  (both ends must share the same parent level). Same-reference return when
 *  nothing crosses. */
export function pruneCrossLevelEdges(nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode'>>, edges: Edge[]): Edge[] {
    const parentOf = new Map(nodes.map((n) => [n.id, n.parentNode ?? null]));
    const pruned = edges.filter((edge) => {
        if (!parentOf.has(edge.source) || !parentOf.has(edge.target)) return true;
        return parentOf.get(edge.source) === parentOf.get(edge.target);
    });
    return pruned.length === edges.length ? edges : pruned;
}

/**
 * Config of a node freshly added in the designer: a copy of the descriptor's
 * `initialConfig` preset (e.g. the Ask-user-input node opens "On the
 * triggering device"). Applied at creation only — unlike a config field's
 * `defaultValue`, which the sidebar form would fill into an absent key of an
 * existing node on its next save, so saved nodes keep their behaviour.
 */
export function initialNodeConfig(descriptor: Pick<INodeTypeDescriptor, 'initialConfig'>): Record<string, unknown> {
    const preset = descriptor.initialConfig;
    if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return {};
    return structuredClone(preset);
}

// ── Canvas placement helpers ─────────────────────────────────────────

/** Smallest free `n<k>` id — collision-free against the existing node ids. */
export function nextNodeId(nodes: Array<{ id: string }>): string {
    const used = new Set(nodes.map((node) => node.id));
    let counter = 1;
    while (used.has(`n${counter}`)) counter++;
    return `n${counter}`;
}

/** A free spot for a new node: right of the right-most node (strictly greater
 *  x than every existing node, so the spot is always unoccupied). */
export function nextNodePosition(nodes: Array<Pick<Node<WorkflowNodeData>, 'position'>>): { x: number; y: number } {
    if (nodes.length === 0) return { x: 80, y: 120 };
    let rightmost = nodes[0];
    for (const node of nodes) {
        if (node.position.x > rightmost.position.x) rightmost = node;
    }
    return { x: rightmost.position.x + 260, y: rightmost.position.y };
}

// ── Empty-state placeholders ─────────────────────────────────────────

/** Dashed "Add trigger" / "Add action" hint nodes shown while the graph is
 *  still missing that part. Render-time overlay only. */
export const WORKFLOW_PLACEHOLDER_NODE_TYPE = 'workflowPlaceholder';

export const PLACEHOLDER_TRIGGER_ID = 'placeholder:trigger';
export const PLACEHOLDER_ACTION_ID = 'placeholder:action';
export const PLACEHOLDER_LOOP_START_PREFIX = 'placeholder:loopstart:';
export const PLACEHOLDER_LOOP_ADD_PREFIX = 'placeholder:loopadd:';

/** dataTransfer MIME key carrying a node type id during palette drag & drop. */
export const NODE_DRAG_MIME = 'application/x-herp-workflow-nodetype';

/** The edge-drop ghost node (drop a connection onto empty canvas). */
export const WORKFLOW_GHOST_NODE_TYPE = 'workflowGhost';
export const GHOST_NODE_ID = 'placeholder:ghost';
export const GHOST_EDGE_ID = 'placeholder:ghost-edge';

/** The placeholder kind behind a canvas node id, undefined for real nodes. */
export function placeholderKindOf(id: string | undefined): 'trigger' | 'action' | undefined {
    if (id === PLACEHOLDER_TRIGGER_ID) return 'trigger';
    if (id === PLACEHOLDER_ACTION_ID) return 'action';
    return undefined;
}

/** True for every render-time overlay node id (empty-state placeholders,
 *  edge-drop ghost). Overlay nodes are never in the designer store — their
 *  ReactFlow changes must never cause store writes (see
 *  nodeChangesActionAtom). */
export function isOverlayNodeId(id: string | undefined): boolean {
    return id !== undefined && id.startsWith('placeholder:');
}

/** Horizontal gap between a (real or hinted) trigger and the action hint. */
const PLACEHOLDER_GAP_X = 320;

/**
 * Derive the placeholder overlay for the current graph: a dashed trigger
 * hint while no trigger node exists, a dashed action hint while no
 * non-trigger node exists, connected with a dashed edge (from the real
 * trigger's first branch once one exists). The overlay is appended to the
 * rendered nodes/edges only — placeholders never enter the designer store,
 * the history or the saved workflow.
 */
export function derivePlaceholders(
    nodes: Node<WorkflowNodeData>[],
    edges: Edge[] = [],
): { nodes: Node<WorkflowPlaceholderData>[]; edges: Edge[] } {
    const trigger = nodes.find((node) => node.data.descriptor.trigger === true);
    const hasAction = nodes.some((node) => node.data.descriptor.trigger !== true);

    const shared = {
        type: WORKFLOW_PLACEHOLDER_NODE_TYPE,
        draggable: false,
        // selectable keeps the node wrapper's pointer events alive (ReactFlow
        // sets pointer-events:none on non-selectable non-draggable nodes and
        // the picker click would never land). The select change itself is a
        // no-op: placeholders are not in the store, applyNodeChanges drops
        // changes for unknown ids.
        selectable: true,
        connectable: false,
        deletable: false,
        style: { width: 200 },
    };

    const placeholderNodes: Node<WorkflowPlaceholderData>[] = [];
    const placeholderEdges: Edge[] = [];
    if (!trigger) {
        placeholderNodes.push({
            ...shared,
            id: PLACEHOLDER_TRIGGER_ID,
            position: { x: 100, y: 200 },
            data: { kind: 'trigger' },
        });
    }
    if (!hasAction) {
        const anchor = trigger?.position ?? { x: 100, y: 200 };
        placeholderNodes.push({
            ...shared,
            id: PLACEHOLDER_ACTION_ID,
            position: { x: anchor.x + PLACEHOLDER_GAP_X, y: anchor.y },
            data: { kind: 'action' },
        });
        placeholderEdges.push({
            id: 'placeholder:edge',
            source: trigger ? trigger.id : PLACEHOLDER_TRIGGER_ID,
            // The real trigger's handles are its branch ids; the placeholder
            // trigger exposes a single id-less handle.
            sourceHandle: trigger ? branchesOf(trigger)[0] : undefined,
            target: PLACEHOLDER_ACTION_ID,
            // Built-in bezier (NOT 'default' — that is remapped to the
            // gradient EdgeLine, which reads node descriptors overlays
            // don't have) so the hint curves like the real edges.
            type: 'simplebezier',
            animated: true,
            deletable: false,
            focusable: false,
            // The hint edge never captures pointer events — it cannot be
            // selected or deleted, only looked at.
            style: { opacity: 0.5, pointerEvents: 'none' },
        });
    }

    // Dashed hint edge between two overlay/real nodes (loop overlays).
    const dashedEdge = (id: string, source: string, target: string): Edge => ({
        id,
        source,
        target,
        type: 'simplebezier',
        animated: true,
        deletable: false,
        focusable: false,
        style: { opacity: 0.5, pointerEvents: 'none' },
    });

    // Loop-start overlays: every container shows a fixed "per item /
    // iteration" start chip — the visual counterpart of the engine's seeded
    // virtual subgraph start — wired to its root children (no incoming
    // sibling edge) with dashed edges. An empty container additionally gets
    // a clickable "Add node" hint.
    for (const group of nodes) {
        if (group.type !== WORKFLOW_GROUP_NODE_TYPE) continue;
        const height = numericStyle(group.style?.height, GROUP_DEFAULT_HEIGHT);
        const startId = `${PLACEHOLDER_LOOP_START_PREFIX}${group.id}`;
        const startPosition = { x: 12, y: Math.max(GROUP_CHILD_MIN_Y, Math.round(height / 2) - 24) };
        placeholderNodes.push({
            ...shared,
            id: startId,
            parentNode: group.id,
            position: startPosition,
            style: { width: 150 },
            // Draggable connection source: pulling a connection from the
            // start chip into empty container space arms the ghost picker
            // (same flow as the root canvas).
            connectable: true,
            data: { kind: 'loopStart', containerId: group.id },
        });
        const children = nodes.filter((n) => n.parentNode === group.id && n.type !== WORKFLOW_PLACEHOLDER_NODE_TYPE);
        const childIds = new Set(children.map((n) => n.id));
        const roots = children.filter((n) => !edges.some((e) => e.target === n.id && childIds.has(e.source)));
        for (const root of roots) {
            // Rendered like a REAL edge (gradient EdgeLine, chip color →
            // node color) — only non-interactive.
            placeholderEdges.push({
                id: `placeholder:loopstart-edge:${group.id}:${root.id}`,
                source: startId,
                sourceHandle: DEFAULT_BRANCH,
                target: root.id,
                type: WORKFLOW_EDGE_TYPE,
                deletable: false,
                focusable: false,
                style: { pointerEvents: 'none' },
            });
        }
        if (children.length === 0) {
            const addId = `${PLACEHOLDER_LOOP_ADD_PREFIX}${group.id}`;
            placeholderNodes.push({
                ...shared,
                id: addId,
                parentNode: group.id,
                position: { x: startPosition.x + 190, y: startPosition.y },
                data: { kind: 'loopAdd', containerId: group.id },
            });
            placeholderEdges.push(dashedEdge(`placeholder:loopadd-edge:${group.id}`, startId, addId));
        }
    }
    return { nodes: placeholderNodes, edges: placeholderEdges };
}
