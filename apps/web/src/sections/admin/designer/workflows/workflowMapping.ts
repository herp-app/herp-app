import type { Connection, Edge, Node } from 'reactflow';
import type { IWorkflow, IWorkflowEdge, IWorkflowNode } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowNodeData } from './workflowTypes';

/**
 * Pure mapping + validation helpers between the persisted `IWorkflow`
 * config shape (nodes/edges with named branches) and the ReactFlow canvas
 * model. No React, no Jotai — fully unit-testable (see workflowMapping.spec).
 */

/** The single ReactFlow node type every workflow node renders as. */
export const WORKFLOW_NODE_TYPE = 'workflowNode';

/** The ReactFlow edge type (renders via EdgeLine). */
export const WORKFLOW_EDGE_TYPE = 'edgeLine';

export const DEFAULT_BRANCH = 'default';

/** Switch derives its branch handles from `config.cases[].branch`. */
export const SWITCH_NODE_TYPE_ID = 'workflow/logic/switch';

/** Variables nodes publish their freeform inputs as `vars.*` context keys. */
export const VARIABLES_NODE_TYPE_ID = 'workflow/utility/variables';

const META_KEYS = ['_hid', 'bundle', 'name', 'label', 'description', 'debug', 'concurrency', 'timeout', 'runAs'] as const;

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
        unknown: true,
    };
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

export function toReactFlow(
    workflow: IWorkflow,
    descriptors: Map<string, INodeTypeDescriptor>,
): { nodes: Node<WorkflowNodeData>[]; edges: Edge[] } {
    const nodes = (workflow.nodes ?? []).map((node): Node<WorkflowNodeData> => {
        const descriptor = descriptors.get(node.nodeType);
        const data: WorkflowNodeData = {
            descriptor: descriptor ?? unknownDescriptor(node.nodeType),
            config: node.config ?? {},
            inputs: node.inputs ?? {},
        };
        if (node.label !== undefined) data.label = node.label;
        if (!descriptor) {
            data.touched = true;
            data.errors = [`Unknown node type "${node.nodeType}"`];
        }
        return {
            id: node.id,
            type: WORKFLOW_NODE_TYPE,
            position: { x: node.position?.x ?? 0, y: node.position?.y ?? 0 },
            data,
        };
    });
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
        if (Object.keys(node.data.config).length > 0) out.config = node.data.config;
        if (Object.keys(node.data.inputs).length > 0) out.inputs = node.data.inputs;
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
