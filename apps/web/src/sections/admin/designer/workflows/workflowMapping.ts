import type { Connection, Edge, Node } from 'reactflow';
import type { IField, ISchema, IWorkflow, IWorkflowEdge, IWorkflowNode } from 'herp-types';
import { parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowNodeData, WorkflowPlaceholderData } from './workflowTypes';

/**
 * Pure mapping + validation helpers between the persisted `IWorkflow`
 * config shape (nodes/edges with named branches) and the ReactFlow canvas
 * model. No React, no Jotai — fully unit-testable (see workflowMapping.spec).
 */

/** The single ReactFlow node type every regular workflow node renders as. */
export const WORKFLOW_NODE_TYPE = 'workflowNode';

/** Loop containers (forEach/while) render as a group node children can be
 *  placed into (`IWorkflowNode.parent`). */
export const WORKFLOW_GROUP_NODE_TYPE = 'workflowGroup';

/** The ReactFlow edge type (renders via EdgeLine). */
export const WORKFLOW_EDGE_TYPE = 'edgeLine';

/** Initial canvas size of a freshly placed loop container. Containers are
 *  manually resizable (NodeResizer, size persisted on the workflow node);
 *  persisted child positions keep growing the box on load
 *  (see containerDimensions). */
export const GROUP_DEFAULT_WIDTH = 480;
export const GROUP_DEFAULT_HEIGHT = 280;

/** Free space kept right of / below the outermost child. */
const GROUP_CHILD_MARGIN_X = 260;
const GROUP_CHILD_MARGIN_Y = 140;

/** Padding a dropped child keeps from the container's label row / left edge. */
export const GROUP_CHILD_MIN_X = 16;
export const GROUP_CHILD_MIN_Y = 48;

export const DEFAULT_BRANCH = 'default';

/** Switch derives its branch handles from `config.cases[].branch`. */
export const SWITCH_NODE_TYPE_ID = 'workflow/logic/switch';

/** If/While get the context-path conditions builder for `config.conditions`. */
export const IF_NODE_TYPE_ID = 'workflow/logic/if';
export const WHILE_NODE_TYPE_ID = 'workflow/logic/while';

/** ForEach containers publish `loop.item` + `loop.index`; While only `loop.index`. */
export const FOREACH_NODE_TYPE_ID = 'workflow/logic/forEach';

/** Variables nodes publish their freeform inputs as `vars.*` context keys. */
export const VARIABLES_NODE_TYPE_ID = 'workflow/utility/variables';

/** Ask-user nodes expand their inline form as `values.<field>` output keys. */
export const ASK_USER_NODE_TYPE_ID = 'workflow/data/askUser';

export const FETCH_NODE_TYPE_ID = 'workflow/data/fetch';

export const FETCH_LIST_NODE_TYPE_ID = 'workflow/data/fetchList';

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
    for (const template of templates) {
        let hasValue = false;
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

const META_KEYS = ['_hid', 'bundle', 'name', 'label', 'description', 'icon', 'debug', 'disabled', 'concurrency', 'timeout', 'runAs'] as const;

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
    return descriptor.container === true ? WORKFLOW_GROUP_NODE_TYPE : WORKFLOW_NODE_TYPE;
}

/** Canvas size of a loop container so every child (positions are relative to
 *  the container) fits inside — extent:'parent' clamps children to this box. */
export function containerDimensions(children: Array<Pick<Node, 'position'>>): { width: number; height: number } {
    let width = GROUP_DEFAULT_WIDTH;
    let height = GROUP_DEFAULT_HEIGHT;
    for (const child of children) {
        width = Math.max(width, child.position.x + GROUP_CHILD_MARGIN_X);
        height = Math.max(height, child.position.y + GROUP_CHILD_MARGIN_Y);
    }
    return { width, height };
}

export function toReactFlow(
    workflow: IWorkflow,
    descriptors: Map<string, INodeTypeDescriptor>,
): { nodes: Node<WorkflowNodeData>[]; edges: Edge[] } {
    const configNodes = workflow.nodes ?? [];
    // ReactFlow requires parent nodes BEFORE their children in the array —
    // normalize the order (top-level first, container children after).
    const ordered = [...configNodes.filter((n) => !n.parent), ...configNodes.filter((n) => !!n.parent)];
    const nodes = ordered.map((node): Node<WorkflowNodeData> => {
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
        if (node.parent) {
            rf.parentNode = node.parent;
            rf.extent = 'parent';
        }
        return rf;
    });
    // Size every container: the persisted (manually resized) size is the
    // floor, children outside it still grow the box on load.
    for (const node of nodes) {
        if (node.type !== WORKFLOW_GROUP_NODE_TYPE) continue;
        const source = configNodes.find((n) => n.id === node.id);
        const fit = containerDimensions(nodes.filter((n) => n.parentNode === node.id));
        node.style = {
            width: Math.max(typeof source?.width === 'number' ? source.width : 0, fit.width),
            height: Math.max(typeof source?.height === 'number' ? source.height : 0, fit.height),
        };
    }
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
    if (meta.concurrency !== undefined) workflow.concurrency = meta.concurrency;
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
        // Containers persist their canvas size (manually resizable).
        if (node.type === WORKFLOW_GROUP_NODE_TYPE) {
            const width = numericStyle(node.style?.width, GROUP_DEFAULT_WIDTH);
            const height = numericStyle(node.style?.height, GROUP_DEFAULT_HEIGHT);
            out.width = Math.round(width);
            out.height = Math.round(height);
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
 * The output branch handles a node exposes on the canvas. Switch nodes derive
 * them from their own `config.cases[].branch` + "default"; everything else
 * uses the descriptor's declared branches.
 */
export function branchesOf(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    const { descriptor, config } = node.data;
    if (descriptor.id === SWITCH_NODE_TYPE_ID) {
        const cases = Array.isArray(config.cases) ? config.cases : [];
        const branches: string[] = [];
        for (const item of cases) {
            if (!item || typeof item !== 'object') continue;
            const branch = (item as { branch?: unknown }).branch;
            if (typeof branch === 'string' && branch.length > 0 && !branches.includes(branch)) {
                branches.push(branch);
            }
        }
        if (!branches.includes(DEFAULT_BRANCH)) branches.push(DEFAULT_BRANCH);
        return branches;
    }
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

/** All transitive predecessors of `nodeId` (excluding the node itself).
 *  Cycle-safe via a visited set. */
export function upstreamNodeIds(nodeId: string, edges: Array<Pick<Edge, 'source' | 'target'>>): Set<string> {
    const incoming = new Map<string, string[]>();
    for (const edge of edges) {
        const list = incoming.get(edge.target) ?? [];
        list.push(edge.source);
        incoming.set(edge.target, list);
    }
    const result = new Set<string>();
    const stack: string[] = [...(incoming.get(nodeId) ?? [])];
    while (stack.length > 0) {
        const current = stack.pop() as string;
        if (current === nodeId || result.has(current)) continue;
        result.add(current);
        for (const predecessor of incoming.get(current) ?? []) stack.push(predecessor);
    }
    return result;
}

/**
 * Upstream analysis respecting loop containers: a container CHILD sees its
 * sibling predecessors (sibling edges only) PLUS everything upstream of the
 * container itself — exactly the data its runtime child scope can read. The
 * container is NOT included (its outputs publish only after it completes).
 * Top-level nodes fall back to the plain upstream walk.
 */
export function upstreamNodeIdsScoped(
    nodeId: string,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
): Set<string> {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node?.parentNode) return upstreamNodeIds(nodeId, edges);
    const siblings = new Set(nodes.filter((n) => n.parentNode === node.parentNode).map((n) => n.id));
    const siblingEdges = edges.filter((edge) => siblings.has(edge.source) && siblings.has(edge.target));
    const result = upstreamNodeIds(nodeId, siblingEdges);
    for (const id of upstreamNodeIds(node.parentNode, edges)) result.add(id);
    return result;
}

// ── Condition field-path options ─────────────────────────────────────

/**
 * One grouped option of the conditions builder's field autocomplete: a
 * context path in dot notation — exactly the mingo field key the engine
 * evaluates against the job context root.
 */
export interface ConditionFieldOption {
    /** Context path, e.g. `trigger.content.amount` or `nodes.n2.total`. */
    path: string;
    /** Display label — the path itself, so choosing an option shows exactly
     *  the key that gets saved. */
    label: string;
    /** Grouping header: the context root (`trigger`, `nodes`, `vars`,
     *  `workflow`, `loop`, `currentUser`). */
    group: string;
    /** herp fieldType of the value at this path where one is KNOWN — the
     *  descriptors' declared output schemas, `loop.index` (number) and the
     *  static `workflow.*` meta (string). Drives the typed operator list and
     *  value editor of the conditions builder; absent (vars, currentUser,
     *  freeform-mirrored keys, `loop.item`) = unknown shape → the builder's
     *  generic treatment. */
    fieldType?: string;
}

/** One published output key of a node with its declared fieldType — absent
 *  for freeform-mirrored input keys (their value shape is up to the author). */
export interface PublishedOutputField {
    key: string;
    fieldType?: string;
}

/** The bundle/entity a `Content__<bundle>__<entity>` reference field points
 *  at — the key into the entity-schema map. Undefined for non-content
 *  references (config types etc.). */
export function contentReferenceBinding(field: IField): { bundle: string; entity: string } | undefined {
    const type = (field as IField & { reference?: { type?: string } }).reference?.type;
    if (typeof type !== 'string') return undefined;
    const parts = type.split('__');
    if (parts.length !== 3 || parts[0] !== 'Content') return undefined;
    return { bundle: parts[1], entity: parts[2] };
}

interface IFlattenOptions {
    /** Entity field schemas by "bundle/entity" — enables descending into
     *  reference fields. */
    entitySchemas?: Record<string, ISchema>;
    /** How many REFERENCE hops may be descended (the fetch node's
     *  populateLevel): without runtime populate the stored value is a hid
     *  and deeper paths would never match. */
    referenceDepth?: number;
}

/** Depth-first `prefix.<key>` paths of a schema, descending into DOCUMENT
 *  fields up to `depth` levels (the whole nested shape, not just level 1)
 *  and — while `referenceDepth` allows — into the schemas of referenced
 *  entities (mirrors the runtime populate). */
function flattenFieldPaths(
    schema: ISchema,
    prefix: string,
    depth: number,
    out: PublishedOutputField[],
    options: IFlattenOptions = {},
): void {
    for (const [key, field] of Object.entries(schema)) {
        if (!field || typeof field !== 'object' || typeof field.fieldType !== 'string') continue;
        const path = `${prefix}.${key}`;
        out.push({ key: path, fieldType: field.fieldType });
        if (depth <= 1) continue;
        const sub = (field as IField & { fields?: ISchema }).fields;
        // Blocks carry their variants in `fields` like documents — the
        // runtime value nests the SET variant under its key, so paths into
        // every variant are offered.
        if ((field.fieldType === 'document' || field.fieldType === 'block') && sub && typeof sub === 'object') {
            flattenFieldPaths(sub, path, depth - 1, out, options);
            continue;
        }
        if (field.fieldType === 'reference' && (options.referenceDepth ?? 0) > 0 && options.entitySchemas) {
            const binding = contentReferenceBinding(field);
            const target = binding ? options.entitySchemas[`${binding.bundle}/${binding.entity}`] : undefined;
            if (target) {
                flattenFieldPaths(target, path, depth - 1, out, {
                    ...options,
                    referenceDepth: (options.referenceDepth ?? 0) - 1,
                });
            }
        }
    }
}

/** Key + declared-type pairs a node publishes to `nodes.<id>` at runtime:
 *  its declared output schema when present; freeform nodes without one
 *  (Value/Debug/Variables) republish their resolved inputs 1:1 — mirror the
 *  design-time input keys untyped. Field-level twin of
 *  WorkflowContextPublisher's `nodes` schema publishing. */
export function nodePublishedOutputFields(
    node: Pick<Node<WorkflowNodeData>, 'data'>,
    /** Entity field schemas by "bundle/entity" (see useEntitySchemas) —
     *  expands fetch outputs into typed `content.<field>` keys. */
    entitySchemas?: Record<string, ISchema>,
): PublishedOutputField[] {
    // Fetch nodes: expand the bound entity's fields as typed
    // `content.<field>` keys — a condition on `nodes.x.content` alone is
    // useless, the record's fields are what one filters on. Lists keep
    // their declared shape (`items`/`length`) — per-element paths make no
    // sense in a condition.
    if (node.data.descriptor.id === FETCH_NODE_TYPE_ID && entitySchemas) {
        const binding = entityBindingOf(node);
        const fields = binding ? entitySchemas[`${binding.bundle}/${binding.entity}`] : undefined;
        if (fields && Object.keys(fields).length > 0) {
            const populateLevel = (node.data.config as { populateLevel?: unknown }).populateLevel;
            const referenceDepth = typeof populateLevel === 'number' && populateLevel > 0 ? populateLevel : 0;
            const expanded: PublishedOutputField[] = [];
            flattenFieldPaths(fields, 'content', 4 + referenceDepth, expanded, { entitySchemas, referenceDepth });
            return expanded;
        }
    }
    // Ask-user nodes publish the submitted form values — expand the inline
    // form's fields as typed `values.<name>` keys so downstream pills and
    // condition paths see the form structure instead of one opaque blob.
    if (node.data.descriptor.id === ASK_USER_NODE_TYPE_ID) {
        const parsed = parseWorkflowUserForm(node.data.config.formSchema);
        const formFields = parsed ? workflowUserFormSchema(parsed) : {};
        const expanded: PublishedOutputField[] = [];
        flattenFieldPaths(formFields, 'values', 3, expanded);
        if (expanded.length > 0) {
            return [...expanded, { key: 'taskHid', fieldType: 'string' }];
        }
        // Empty/unreadable form: fall through to the declared schema.
    }
    const declared = node.data.descriptor.outputSchema;
    if (declared && Object.keys(declared).length > 0) {
        return Object.entries(declared).map(([key, field]) => ({ key, fieldType: field.fieldType }));
    }
    if (!node.data.descriptor.freeformInputs) return [];
    return Object.keys(node.data.inputs).map((key) => ({ key }));
}

/** The keys a node publishes to `nodes.<id>` at runtime — key-level view of
 *  nodePublishedOutputFields (shared with the context publisher). */
export function nodePublishedOutputKeys(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    return nodePublishedOutputFields(node).map((field) => field.key);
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
        if (node.data.descriptor.id !== VARIABLES_NODE_TYPE_ID) continue;
        for (const key of Object.keys(node.data.inputs)) {
            if (!keys.includes(key)) keys.push(key);
        }
    }
    return keys;
}

/** Static `workflow.*` job-meta paths (what the runtime job context seeds). */
const WORKFLOW_META_PATHS = ['name', 'label', 'hid', 'startedAt'] as const;

/** Convenience `currentUser.*` subpaths — the group accepts ANY subpath (the
 *  builder's field side is freeSolo), these are just the common offers. */
const CURRENT_USER_PATHS = ['_hid', 'username', 'email', 'realName'] as const;

/**
 * Grouped context-path options for a node's conditions builder — everything
 * the engine's evaluation snapshot exposes for THIS node at runtime:
 * `trigger.*` from the trigger node's output schema, `nodes.<id>.*` for
 * UPSTREAM nodes only (loop-scope aware via upstreamNodeIdsScoped),
 * `vars.*` from upstream Variables nodes, the static `workflow.*` job meta,
 * `loop.*` while the node lives inside a container, and `currentUser` with
 * free subpaths. The options are offers, not a whitelist — the builder's
 * field side stays freeSolo (arbitrary paths and `{{…}}` computed keys).
 */
export function conditionFieldOptions(
    nodeId: string,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode' | 'data'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    /** Entity field schemas by "bundle/entity" (see useEntitySchemas). */
    entitySchemas?: Record<string, ISchema>,
): ConditionFieldOption[] {
    const option = (group: string, path: string, fieldType?: string): ConditionFieldOption =>
        ({ path, label: path, group, ...(fieldType !== undefined ? { fieldType } : {}) });
    const options: ConditionFieldOption[] = [];

    const trigger = nodes.find((node) => node.data.descriptor.trigger);
    for (const [key, field] of Object.entries(trigger?.data.descriptor.outputSchema ?? {})) {
        options.push(option('trigger', `trigger.${key}`, field.fieldType));
    }

    // Container-aware: a loop child sees its sibling predecessors plus
    // everything upstream of the container (= its runtime child scope).
    const upstream = upstreamNodeIdsScoped(nodeId, nodes, edges);
    for (const node of nodes) {
        if (!upstream.has(node.id)) continue;
        for (const { key, fieldType } of nodePublishedOutputFields(node, entitySchemas)) {
            options.push(option('nodes', `nodes.${node.id}.${key}`, fieldType));
        }
    }

    // Variable value shapes are up to the author — untyped on purpose.
    for (const key of upstreamVariablesKeys(nodes, upstream)) {
        options.push(option('vars', `vars.${key}`));
    }

    for (const key of WORKFLOW_META_PATHS) {
        options.push(option('workflow', `workflow.${key}`, 'string'));
    }

    // Loop scope: exists at runtime exactly while the node is a container
    // child; `item` only inside a ForEach (its shape is collection-defined).
    const self = nodes.find((node) => node.id === nodeId);
    const parent = self?.parentNode ? nodes.find((node) => node.id === self.parentNode) : undefined;
    if (parent) {
        if (parent.data.descriptor.id === FOREACH_NODE_TYPE_ID) options.push(option('loop', 'loop.item'));
        options.push(option('loop', 'loop.index', 'number'));
    }

    options.push(option('currentUser', 'currentUser'));
    for (const key of CURRENT_USER_PATHS) {
        options.push(option('currentUser', `currentUser.${key}`));
    }

    return options;
}

// ── Drop into a container ────────────────────────────────────────────

export interface ContainerDrop {
    parentId: string;
    /** Position RELATIVE to the container (ReactFlow child semantics). */
    position: { x: number; y: number };
}

function numericStyle(value: number | string | undefined, fallback: number): number {
    return typeof value === 'number' ? value : fallback;
}

/**
 * Drag-onto-group detection (used by onNodeDragStop): returns the container
 * a just-dropped node landed in — the node's center inside the group's box —
 * with its position converted to container-relative coordinates (clamped
 * below the label row). Ineligible drops return undefined: nodes that
 * already have a parent (extent:'parent' keeps them inside anyway),
 * containers (nesting is not supported) and triggers.
 */
export function findContainerDrop(
    node: Node<WorkflowNodeData>,
    nodes: Node<WorkflowNodeData>[],
): ContainerDrop | undefined {
    if (node.parentNode) return undefined;
    if (node.data.descriptor.container === true || node.data.descriptor.trigger) return undefined;
    const absolute = node.positionAbsolute ?? node.position;
    const centerX = absolute.x + (node.width ?? 0) / 2;
    const centerY = absolute.y + (node.height ?? 0) / 2;
    for (const candidate of nodes) {
        if (candidate.id === node.id || candidate.type !== WORKFLOW_GROUP_NODE_TYPE) continue;
        const width = numericStyle(candidate.style?.width, GROUP_DEFAULT_WIDTH);
        const height = numericStyle(candidate.style?.height, GROUP_DEFAULT_HEIGHT);
        const inside = centerX >= candidate.position.x && centerX <= candidate.position.x + width
            && centerY >= candidate.position.y && centerY <= candidate.position.y + height;
        if (!inside) continue;
        return {
            parentId: candidate.id,
            position: {
                x: Math.max(GROUP_CHILD_MIN_X, Math.round(absolute.x - candidate.position.x)),
                y: Math.max(GROUP_CHILD_MIN_Y, Math.round(absolute.y - candidate.position.y)),
            },
        };
    }
    return undefined;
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
