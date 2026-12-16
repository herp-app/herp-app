import type { Connection, Edge, EdgeChange, Node, NodeChange } from 'reactflow';
import type { Getter } from 'jotai';
import type { IWorkflow } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowDesignerState, WorkflowNodeData } from './workflowTypes';
import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { addEdge, applyEdgeChanges, applyNodeChanges } from 'reactflow';
import { getSchemaValidation } from '../../../../components/forms/SchemaValidator';
import { useHistory } from '../_shared/history/HistoryProvider';
import {
    DEFAULT_BRANCH,
    GROUP_DEFAULT_HEIGHT,
    GROUP_DEFAULT_WIDTH,
    COMMENT_DEFAULT_WIDTH,
    COMMENT_DEFAULT_HEIGHT,
    COMMENT_NODE_Z_INDEX,
    WORKFLOW_COMMENT_NODE_TYPE,
    WORKFLOW_GROUP_NODE_TYPE,
    canPlaceInContainer,
    containerSubtreeLevels,
    descendantIds,
    fitContainerSizes,
    initialNodeConfig,
    isOverlayNodeId,
    isValidConnection,
    nextNodeId,
    nextNodePosition,
    orderParentsFirst,
    placementRefusal,
    pruneCrossLevelEdges,
    pruneOrphanedNodeEdges,
    requirementErrors,
    rfEdge,
    rfNodeType,
    withoutExpressionValues,
} from './workflowMapping';

/**
 * @file Per-instance workflow designer state (Pattern P): keyed atoms
 * (`Record<instanceId, T>`), write-only action atoms, read hooks with
 * useMemo, provider with an instance counter + cleanup. History integration
 * follows the LayoutDesignerBridge model — actions return prev/next
 * snapshots and the action hooks push them into the central
 * `<HistoryProvider>`; undo/redo restores {nodes, edges, meta} wholesale
 * via a registered setter. Selection is NOT part of history. A freshly
 * added node starts with its descriptor's `initialConfig` preset. Nodes move
 * between loop levels in one batch action (drops, "Move out of loop"); the
 * store keeps parents before children and grows enclosing containers to fit.
 * Revalidation re-derives the always-on errors (unknown type, detached
 * persisted parent, unmet requirements) from durable node data. A run the
 * run list asks for enters trace mode once its workflow is loaded.
 */

export const WORKFLOW_HISTORY_MODULE_ID = 'workflowDesigner';

// ── Validation ───────────────────────────────────────────────────────

/** Validate a node's data against the descriptor. Requirement errors (unmet
 *  `requires` entries against the workflow meta), the unknown-type and the
 *  detached-parent error are ALWAYS computed; the config/inputs schema
 *  errors stay gated by `touched` (touched = was deselected at least once). */
function validateNodeData(data: WorkflowNodeData, meta: Partial<IWorkflow>): string[] | undefined {
    const errors: string[] = [];
    // Re-derive the unknown-type error from the durable descriptor flag —
    // the placeholder descriptor has empty schemas, so without this the
    // error set by toReactFlow would be wiped on the first revalidation.
    if (data.descriptor.unknown) {
        errors.push(`Unknown node type "${data.descriptor.id}"`);
    }
    // Same for a persisted parent toReactFlow had to detach: the chip stays
    // until a move puts the node into a loop (moveNodesActionAtom).
    if (data.parentError !== undefined) errors.push(data.parentError);
    errors.push(...requirementErrors(data.descriptor, meta));
    if (data.touched) {
        // Expression-valued keys count as filled and skip the typed checks —
        // e.g. a relative due date `{{date(now+7d)}}` in a date input.
        if (data.descriptor.configurationSchema && Object.keys(data.descriptor.configurationSchema).length > 0) {
            const config = withoutExpressionValues(data.descriptor.configurationSchema, data.config);
            try {
                getSchemaValidation(config.schema).validateSync({ ...config.values });
            } catch {
                errors.push('Configuration incomplete');
            }
        }
        if (!data.descriptor.freeformInputs && data.descriptor.inputSchema && Object.keys(data.descriptor.inputSchema).length > 0) {
            const inputs = withoutExpressionValues(data.descriptor.inputSchema, data.inputs);
            try {
                getSchemaValidation(inputs.schema).validateSync({ ...inputs.values });
            } catch {
                errors.push('Inputs incomplete');
            }
        }
    }
    return errors.length > 0 ? errors : undefined;
}

/** Re-run validation for a node's data; returns a fresh data object. */
function revalidate(data: WorkflowNodeData, meta: Partial<IWorkflow>): WorkflowNodeData {
    const errors = validateNodeData(data, meta);
    const next: WorkflowNodeData = { ...data };
    if (errors) next.errors = errors;
    else delete next.errors;
    return next;
}

// ── Per-instance state atoms (keyed by instanceId) ───────────────────

const workflowNodesAtom = atom<Record<string, Node<WorkflowNodeData>[]>>({});
workflowNodesAtom.debugLabel = 'WorkflowDesigner:nodes';

const workflowEdgesAtom = atom<Record<string, Edge[]>>({});
workflowEdgesAtom.debugLabel = 'WorkflowDesigner:edges';

const workflowMetaAtom = atom<Record<string, Partial<IWorkflow>>>({});
workflowMetaAtom.debugLabel = 'WorkflowDesigner:meta';

const workflowSelectedNodeIdAtom = atom<Record<string, string | undefined>>({});
workflowSelectedNodeIdAtom.debugLabel = 'WorkflowDesigner:selectedNodeId';

/** Bumped on every history restore (undo AND redo). The sidebar forms fold
 *  this into their `resetSignal` so already-mounted field atoms re-seed
 *  with the restored node config/inputs/meta — otherwise the form keeps
 *  showing (and on the next keystroke re-applies) the pre-undo values. */
const workflowRestoreVersionAtom = atom<Record<string, number>>({});
workflowRestoreVersionAtom.debugLabel = 'WorkflowDesigner:restoreVersion';

/** The job whose trace is shown on the canvas (trace mode). Selection-like
 *  state: NOT part of the history — undo/redo never re-enters trace mode. */
const workflowTraceJobIdAtom = atom<Record<string, string | undefined>>({});
workflowTraceJobIdAtom.debugLabel = 'WorkflowDesigner:traceJobId';

/** A run another page (the run list) asked to show in trace mode once the
 *  designer of its workflow is loaded. Global: the asking page has no
 *  designer instance to address. */
export const requestedTraceJobAtom = atom<{ workflowHid: string; jobId: string } | undefined>(undefined);
requestedTraceJobAtom.debugLabel = 'WorkflowDesigner:requestedTraceJob';

// ── Action atoms ─────────────────────────────────────────────────────
// Each mutating action returns a { prev, next } snapshot pair so the hook
// layer can push it into the history (or null when nothing changed).

interface ActionResult {
    prev: WorkflowDesignerState;
    next: WorkflowDesignerState;
}

function readSnapshot(get: Getter, instanceId: string): WorkflowDesignerState {
    return {
        nodes: get(workflowNodesAtom)[instanceId] ?? [],
        edges: get(workflowEdgesAtom)[instanceId] ?? [],
        meta: get(workflowMetaAtom)[instanceId] ?? {},
    };
}

/** ReactFlow node changes (drag, select, remove, …). Marks nodes touched on
 *  deselect and re-validates them; keeps `selectedNodeId` in sync. */
const nodeChangesActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; changes: NodeChange[] }): ActionResult | null => {
        // Overlay nodes (empty-state placeholders, edge-drop ghost) are NOT
        // in the store. Their changes must be dropped BEFORE any store
        // write: writing an (identical) array would re-derive fresh overlay
        // node objects, ReactFlow would re-measure them and emit the same
        // changes again — an infinite loop. Overlay interaction happens in
        // their picker popovers only, never through selection.
        const storeChanges = p.changes.filter(
            (c) => !('id' in c) || !isOverlayNodeId(c.id),
        );
        if (storeChanges.length === 0) return null;

        const prev = readSnapshot(get, p.instanceId);
        const applied = applyNodeChanges(storeChanges, prev.nodes) as Node<WorkflowNodeData>[];
        const validated = applied.map((node) => {
            const before = prev.nodes.find((n) => n.id === node.id);
            if (before?.selected && !node.selected) {
                return { ...node, data: revalidate({ ...node.data, touched: true }, prev.meta) };
            }
            return node;
        });
        // A manual container resize grows the enclosing containers along
        // (nested loops). Only resize gestures carry `resizing` — the
        // constant measurement changes stay untouched.
        const resized = storeChanges.some((change) => change.type === 'dimensions' && change.resizing !== undefined);
        const next = resized ? fitContainerSizes(validated) : validated;
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: next });
        set(workflowSelectedNodeIdAtom, {
            ...get(workflowSelectedNodeIdAtom),
            [p.instanceId]: next.find((n) => n.selected)?.id,
        });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** ReactFlow edge changes (select, remove). */
const edgeChangesActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; changes: EdgeChange[] }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        const next = applyEdgeChanges(p.changes, prev.edges);
        set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: next });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** User-drawn connection. Silently ignored when invalid (ReactFlow's
 *  `isValidConnection` already blocks these; this is the last gate). */
const connectActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; connection: Connection }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        const { source, target } = p.connection;
        if (!source || !target) return null;
        if (!isValidConnection(p.connection, prev.nodes, prev.edges).valid) return null;
        const branch = p.connection.sourceHandle ?? DEFAULT_BRANCH;
        const nextEdges = addEdge(rfEdge(source, branch, target), prev.edges);
        set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: nextEdges });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** Place a new node with a unique id — at the given position (placeholder /
 *  ghost / drop flows) or at a free default spot (palette click), optionally
 *  connected from an existing node's branch in the same history entry.
 *  Loop containers render as sized group nodes. */
const addNodeActionAtom = atom(
    null,
    (get, set, p: {
        instanceId: string;
        descriptor: INodeTypeDescriptor;
        position?: { x: number; y: number };
        connectFrom?: { nodeId: string; branch: string };
        /** Create directly inside a loop container (position is
         *  container-relative then). A placement the container refuses
         *  (see canPlaceInContainer — e.g. a loop at the nesting limit)
         *  adds nothing; the pickers never offer those types. */
        parentId?: string;
    }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        if (p.parentId !== undefined) {
            const container = prev.nodes.find((n) => n.id === p.parentId);
            if (container?.type !== WORKFLOW_GROUP_NODE_TYPE || !canPlaceInContainer(p.descriptor, p.parentId, prev.nodes)) {
                return null;
            }
        }
        const node: Node<WorkflowNodeData> = {
            id: nextNodeId(prev.nodes),
            type: rfNodeType(p.descriptor),
            // The free default spot is a top-level one (child positions are
            // relative to their containers).
            position: p.position ?? nextNodePosition(prev.nodes.filter((n) => n.parentNode === undefined)),
            // Validated right away: unmet requirement chips (e.g. a cron
            // trigger without runAs) show without waiting for a deselect.
            data: revalidate({ descriptor: p.descriptor, config: initialNodeConfig(p.descriptor), inputs: {} }, prev.meta),
        };
        if (node.type === WORKFLOW_GROUP_NODE_TYPE) {
            node.style = { width: GROUP_DEFAULT_WIDTH, height: GROUP_DEFAULT_HEIGHT };
        }
        if (node.type === WORKFLOW_COMMENT_NODE_TYPE) {
            node.style = { width: COMMENT_DEFAULT_WIDTH, height: COMMENT_DEFAULT_HEIGHT };
            node.zIndex = COMMENT_NODE_Z_INDEX;
        }
        if (p.parentId !== undefined) node.parentNode = p.parentId;
        // A fresh node is selected right away — the sidebar opens its
        // settings without an extra click. The previous selection deselects
        // like a regular ReactFlow deselect (touched + revalidation).
        node.selected = true;
        const deselected = prev.nodes.map((n) => (n.selected
            ? { ...n, selected: false, data: revalidate({ ...n.data, touched: true }, prev.meta) }
            : n));
        // A child (e.g. a nested loop) may overflow its container chain.
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: fitContainerSizes([...deselected, node]) });
        set(workflowSelectedNodeIdAtom, { ...get(workflowSelectedNodeIdAtom), [p.instanceId]: node.id });
        // Triggers never take an inbound edge; a vanished source is ignored.
        if (p.connectFrom && !p.descriptor.trigger
            && prev.nodes.some((n) => n.id === p.connectFrom?.nodeId)) {
            const nextEdges = addEdge(rfEdge(p.connectFrom.nodeId, p.connectFrom.branch, node.id), prev.edges);
            set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: nextEdges });
        }
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** One node's target level and position (see moveNodesActionAtom). */
export interface WorkflowNodeMove {
    nodeId: string;
    /** The container the node ends up in; undefined = the top level. */
    parentId: string | undefined;
    /** Position relative to `parentId` (absolute on the top level). */
    position: { x: number; y: number };
}

/**
 * Move nodes between loop levels in ONE step (a drop — possibly of a
 * multi-selection — or the sidebar's "Move out of loop"): into a container,
 * between nesting levels, out to the enclosing level or the top level, or
 * just a (clamped) reposition on the same level. Last gate of the drop
 * rules: moves the container refuses (placementRefusal: nesting limit,
 * pausing nodes, triggers, comments) or into the node's own subtree are
 * skipped. Edges that would cross a level are pruned (the backend rejects
 * them), parents stay before children (ReactFlow requirement) and every
 * enclosing container grows to fit.
 */
const moveNodesActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; moves: WorkflowNodeMove[] }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        let nodes = prev.nodes;
        let moved = false;
        for (const move of p.moves) {
            const node = nodes.find((n) => n.id === move.nodeId);
            if (!node) continue;
            const reparent = (node.parentNode ?? undefined) !== move.parentId;
            if (reparent && move.parentId !== undefined) {
                const container = nodes.find((n) => n.id === move.parentId);
                if (container?.type !== WORKFLOW_GROUP_NODE_TYPE) continue;
                if (move.parentId === node.id || descendantIds(node.id, nodes).has(move.parentId)) continue;
                const addedLevels = node.data.descriptor.container === true ? containerSubtreeLevels(node.id, nodes) : 0;
                if (placementRefusal(node.data.descriptor, move.parentId, nodes, addedLevels) !== undefined) continue;
            }
            if (!reparent && node.position.x === move.position.x && node.position.y === move.position.y) continue;
            const updated: Node<WorkflowNodeData> = { ...node, position: move.position };
            // Children are never clamped (dragging out reparents instead).
            delete updated.extent;
            if (move.parentId !== undefined) updated.parentNode = move.parentId;
            else delete updated.parentNode;
            // A detached persisted parent is settled once the node lives in a
            // real loop — its chip no longer applies.
            if (move.parentId !== undefined && node.data.parentError !== undefined) {
                const { parentError: _settled, ...data } = node.data;
                updated.data = revalidate(data, prev.meta);
            }
            nodes = nodes.map((n) => (n.id === node.id ? updated : n));
            moved = true;
        }
        const nextNodes = fitContainerSizes(orderParentsFirst(nodes));
        if (!moved && nextNodes === prev.nodes) return null;
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nextNodes });

        const nextEdges = pruneCrossLevelEdges(nextNodes, prev.edges);
        if (nextEdges !== prev.edges) {
            set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: nextEdges });
        }
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** Enter/leave trace mode — selection-like, never recorded in history. */
const setTraceJobActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; jobId: string | undefined }): void => {
        set(workflowTraceJobIdAtom, { ...get(workflowTraceJobIdAtom), [p.instanceId]: p.jobId });
    },
);

/** Replace a node's design-time configuration. */
const setNodeConfigActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; nodeId: string; config: Record<string, unknown> }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        const nextNodes = prev.nodes.map((node) => node.id === p.nodeId
            ? { ...node, data: revalidate({ ...node.data, config: p.config }, prev.meta) }
            : node);
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nextNodes });
        // Prune edges attached to branches that no longer exist (e.g. a
        // removed or renamed switch case) — they would otherwise be
        // invisible on the canvas but still serialized into the yml.
        const changed = nextNodes.find((node) => node.id === p.nodeId);
        if (changed) {
            const nextEdges = pruneOrphanedNodeEdges(changed, prev.edges);
            if (nextEdges !== prev.edges) {
                set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: nextEdges });
            }
        }
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** Set a node's canvas annotations (instance label and/or comment). An
 *  empty string clears the value (label falls back to the descriptor's). */
const setNodeAnnotationsActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; nodeId: string; label?: string; comment?: string }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        const nextNodes = prev.nodes.map((node) => {
            if (node.id !== p.nodeId) return node;
            const data = { ...node.data };
            if (p.label !== undefined) {
                if (p.label.trim().length === 0) delete data.label;
                else data.label = p.label;
            }
            if (p.comment !== undefined) {
                if (p.comment.trim().length === 0) delete data.comment;
                else data.comment = p.comment;
            }
            return { ...node, data };
        });
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nextNodes });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** Replace a node's runtime inputs. */
const setNodeInputsActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; nodeId: string; inputs: Record<string, unknown> }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        const nextNodes = prev.nodes.map((node) => node.id === p.nodeId
            ? { ...node, data: revalidate({ ...node.data, inputs: p.inputs }, prev.meta) }
            : node);
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nextNodes });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** Replace the workflow-level settings (label, concurrency, timeout, …). */
const setMetaActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; meta: Partial<IWorkflow> }): ActionResult | null => {
        const prev = readSnapshot(get, p.instanceId);
        set(workflowMetaAtom, { ...get(workflowMetaAtom), [p.instanceId]: p.meta });
        // Requirement chips depend on the meta (e.g. runAs set/cleared) —
        // revalidate every node against the NEW meta so they toggle live.
        const nextNodes = prev.nodes.map((node) => ({ ...node, data: revalidate(node.data, p.meta) }));
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nextNodes });
        return { prev, next: readSnapshot(get, p.instanceId) };
    },
);

/** History restore: replace {nodes, edges, meta} wholesale. The CURRENT
 *  selection is preserved (selection is not part of history). */
const restoreStateActionAtom = atom(
    null,
    (get, set, p: { instanceId: string; state: WorkflowDesignerState }) => {
        const selectedId = get(workflowSelectedNodeIdAtom)[p.instanceId];
        const nodes = p.state.nodes.map((node) => ({ ...node, selected: node.id === selectedId }));
        set(workflowNodesAtom, { ...get(workflowNodesAtom), [p.instanceId]: nodes });
        set(workflowEdgesAtom, { ...get(workflowEdgesAtom), [p.instanceId]: p.state.edges });
        set(workflowMetaAtom, { ...get(workflowMetaAtom), [p.instanceId]: p.state.meta });
        set(workflowSelectedNodeIdAtom, {
            ...get(workflowSelectedNodeIdAtom),
            [p.instanceId]: nodes.find((n) => n.selected)?.id,
        });
        // Signal mounted sidebar forms to re-seed from the restored state.
        set(workflowRestoreVersionAtom, {
            ...get(workflowRestoreVersionAtom),
            [p.instanceId]: (get(workflowRestoreVersionAtom)[p.instanceId] ?? 0) + 1,
        });
    },
);

// ── React context for the active instance id ─────────────────────────

const WorkflowInstanceContext = React.createContext<string | null>(null);

function useActiveInstanceId(): string | null {
    return useContext(WorkflowInstanceContext);
}

// ── Read hooks ───────────────────────────────────────────────────────

export function useWorkflowNodes(): Node<WorkflowNodeData>[] {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): Node<WorkflowNodeData>[] => (instanceId ? get(workflowNodesAtom)[instanceId] ?? [] : [])),
        [instanceId],
    );
    return useAtomValue(selector);
}

export function useWorkflowEdges(): Edge[] {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): Edge[] => (instanceId ? get(workflowEdgesAtom)[instanceId] ?? [] : [])),
        [instanceId],
    );
    return useAtomValue(selector);
}

export function useWorkflowMeta(): Partial<IWorkflow> {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): Partial<IWorkflow> => (instanceId ? get(workflowMetaAtom)[instanceId] ?? {} : {})),
        [instanceId],
    );
    return useAtomValue(selector);
}

export function useWorkflowSelectedNodeId(): string | undefined {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): string | undefined => (instanceId ? get(workflowSelectedNodeIdAtom)[instanceId] : undefined)),
        [instanceId],
    );
    return useAtomValue(selector);
}

/** Number of history restores (undo/redo) in this instance — feed into a
 *  sidebar Form's `resetSignal` so it re-seeds with the restored values. */
export function useWorkflowRestoreVersion(): number {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): number => (instanceId ? get(workflowRestoreVersionAtom)[instanceId] ?? 0 : 0)),
        [instanceId],
    );
    return useAtomValue(selector);
}

export function useWorkflowSelectedNode(): Node<WorkflowNodeData> | undefined {
    const nodes = useWorkflowNodes();
    const selectedId = useWorkflowSelectedNodeId();
    return useMemo(
        () => (selectedId ? nodes.find((n) => n.id === selectedId) : undefined),
        [nodes, selectedId],
    );
}

/** Enters trace mode for the run the run list asked for, once, when it
 *  belongs to the workflow loaded in this designer. */
export function useRequestedTraceJob(workflowHid: string | undefined): void {
    const requested = useAtomValue(requestedTraceJobAtom);
    const setRequested = useSetAtom(requestedTraceJobAtom);
    const { setTraceJob } = useWorkflowDesignerActions();
    useEffect(() => {
        if (!requested || !workflowHid || requested.workflowHid !== workflowHid) return;
        setTraceJob(requested.jobId);
        setRequested(undefined);
    }, [requested, workflowHid, setTraceJob, setRequested]);
}

/** The job shown in trace mode, undefined while editing. */
export function useWorkflowTraceJobId(): string | undefined {
    const instanceId = useActiveInstanceId();
    const selector = useMemo(
        () => atom((get): string | undefined => (instanceId ? get(workflowTraceJobIdAtom)[instanceId] : undefined)),
        [instanceId],
    );
    return useAtomValue(selector);
}

// ── Action hooks ─────────────────────────────────────────────────────

export interface WorkflowDesignerActions {
    applyNodeChanges: (changes: NodeChange[]) => void;
    applyEdgeChanges: (changes: EdgeChange[]) => void;
    connect: (connection: Connection) => void;
    addNode: (descriptor: INodeTypeDescriptor) => void;
    /** Place a node at an exact position, optionally wired from an existing
     *  node's branch and/or inside a loop container (placeholder, edge-drop
     *  ghost and palette-DnD flows). */
    addNodePlaced: (
        descriptor: INodeTypeDescriptor,
        position: { x: number; y: number },
        connectFrom?: { nodeId: string; branch: string },
        parentId?: string,
    ) => void;
    setNodeConfig: (nodeId: string, config: Record<string, unknown>) => void;
    setNodeInputs: (nodeId: string, inputs: Record<string, unknown>) => void;
    setNodeAnnotations: (nodeId: string, annotations: { label?: string; comment?: string }) => void;
    setMeta: (meta: Partial<IWorkflow>) => void;
    /** Move nodes between loop levels (or reposition them on their level) in
     *  one history entry — merged with the drag of `gestureNodeId`. */
    moveNodes: (moves: WorkflowNodeMove[], gestureNodeId: string) => void;
    /** Move one node into a loop container (parentId set) or to the top
     *  level (undefined), e.g. the sidebar's "Move out of loop". */
    reparentNode: (nodeId: string, parentId: string | undefined, position: { x: number; y: number }) => void;
    /** Enter (jobId) / leave (undefined) trace mode — not recorded in history. */
    setTraceJob: (jobId: string | undefined) => void;
}

export function useWorkflowDesignerActions(): WorkflowDesignerActions {
    const instanceId = useActiveInstanceId();
    const history = useHistory();

    const doNodeChanges = useSetAtom(nodeChangesActionAtom);
    const doEdgeChanges = useSetAtom(edgeChangesActionAtom);
    const doConnect = useSetAtom(connectActionAtom);
    const doAddNode = useSetAtom(addNodeActionAtom);
    const doSetNodeConfig = useSetAtom(setNodeConfigActionAtom);
    const doSetNodeInputs = useSetAtom(setNodeInputsActionAtom);
    const doSetNodeAnnotations = useSetAtom(setNodeAnnotationsActionAtom);
    const doSetMeta = useSetAtom(setMetaActionAtom);
    const doMoveNodes = useSetAtom(moveNodesActionAtom);
    const doSetTraceJob = useSetAtom(setTraceJobActionAtom);

    return useMemo<WorkflowDesignerActions>(() => {
        const push = (result: ActionResult | null, label: string, mergeKey?: string, debounceMs?: number): void => {
            if (!result) return;
            history.push({
                moduleId: WORKFLOW_HISTORY_MODULE_ID,
                prevState: result.prev,
                nextState: result.next,
                label,
                mergeKey,
                debounceMs,
            });
        };
        return {
            applyNodeChanges: (changes) => {
                if (!instanceId) return;
                const result = doNodeChanges({ instanceId, changes });
                // Only structural changes enter the history — selection and
                // dimension changes stay unrecorded.
                if (changes.some((c) => c.type === 'remove')) {
                    // Deleting a node emits its connected-edge removals first
                    // (separate onEdgesChange callback) — the shared 'delete'
                    // mergeKey coalesces the synchronous pair into ONE history
                    // entry so a single undo restores the node WITH its edges.
                    // The short 50ms window keeps two independent delete
                    // gestures from merging.
                    push(result, 'Delete node', 'delete', 50);
                    return;
                }
                const move = changes.find((c) => c.type === 'position');
                if (move && move.type === 'position') {
                    push(result, 'Move node', `move:${move.id}`);
                }
            },
            applyEdgeChanges: (changes) => {
                if (!instanceId) return;
                const result = doEdgeChanges({ instanceId, changes });
                if (changes.some((c) => c.type === 'remove')) {
                    push(result, 'Delete connection', 'delete', 50);
                }
            },
            connect: (connection) => {
                if (!instanceId) return;
                push(doConnect({ instanceId, connection }), 'Connect nodes');
            },
            addNode: (descriptor) => {
                if (!instanceId) return;
                push(doAddNode({ instanceId, descriptor }), 'Add node');
            },
            addNodePlaced: (descriptor, position, connectFrom, parentId) => {
                if (!instanceId) return;
                push(doAddNode({ instanceId, descriptor, position, connectFrom, parentId }), 'Add node');
            },
            setNodeConfig: (nodeId, config) => {
                if (!instanceId) return;
                push(doSetNodeConfig({ instanceId, nodeId, config }), 'Edit node', `cfg:${nodeId}`);
            },
            setNodeInputs: (nodeId, inputs) => {
                if (!instanceId) return;
                push(doSetNodeInputs({ instanceId, nodeId, inputs }), 'Edit node', `cfg:${nodeId}`);
            },
            setNodeAnnotations: (nodeId, annotations) => {
                if (!instanceId) return;
                // Same mergeKey as config/input edits: typing coalesces into
                // one history entry per node.
                push(doSetNodeAnnotations({ instanceId, nodeId, ...annotations }), 'Edit node', `cfg:${nodeId}`);
            },
            setMeta: (meta) => {
                if (!instanceId) return;
                push(doSetMeta({ instanceId, meta }), 'Edit workflow settings', 'meta');
            },
            moveNodes: (moves, gestureNodeId) => {
                if (!instanceId) return;
                // Same mergeKey as the drag's position changes: the drop
                // gesture (move + level change) collapses into ONE history
                // entry.
                push(doMoveNodes({ instanceId, moves }), 'Move node', `move:${gestureNodeId}`);
            },
            reparentNode: (nodeId, parentId, position) => {
                if (!instanceId) return;
                push(doMoveNodes({ instanceId, moves: [{ nodeId, parentId, position }] }),
                    parentId ? 'Move node into loop' : 'Move node out of loop', `move:${nodeId}`);
            },
            setTraceJob: (jobId) => {
                if (!instanceId) return;
                doSetTraceJob({ instanceId, jobId });
            },
        };
    }, [instanceId, history, doNodeChanges, doEdgeChanges, doConnect, doAddNode, doSetNodeConfig, doSetNodeInputs, doSetMeta, doMoveNodes, doSetTraceJob]);
}

// ── Provider ─────────────────────────────────────────────────────────

let instanceCounter = 0;

export interface WorkflowDesignerProviderProps {
    initialNodes: Node<WorkflowNodeData>[];
    initialEdges: Edge[];
    initialMeta: Partial<IWorkflow>;
    children: React.ReactNode;
}

export function WorkflowDesignerProvider(props: WorkflowDesignerProviderProps) {
    const instanceId = useMemo(() => `wfd-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <WorkflowInstanceContext.Provider value={instanceId}>
            <WorkflowDesignerInit instanceId={instanceId} {...props}>
                {props.children}
            </WorkflowDesignerInit>
        </WorkflowInstanceContext.Provider>
    );
}

function WorkflowDesignerInit(props: WorkflowDesignerProviderProps & { instanceId: string }) {
    const history = useHistory();
    const setNodes = useSetAtom(workflowNodesAtom);
    const setEdges = useSetAtom(workflowEdgesAtom);
    const setMeta = useSetAtom(workflowMetaAtom);
    const setSelected = useSetAtom(workflowSelectedNodeIdAtom);
    const setRestoreVersion = useSetAtom(workflowRestoreVersionAtom);
    const setTraceJobId = useSetAtom(workflowTraceJobIdAtom);
    const restoreState = useSetAtom(restoreStateActionAtom);

    // Initialize synchronously on first render so children read the correct
    // state from their first render.
    const initializedRef = useRef(false);
    if (!initializedRef.current) {
        initializedRef.current = true;
        setNodes((all) => ({ ...all, [props.instanceId]: props.initialNodes }));
        setEdges((all) => ({ ...all, [props.instanceId]: props.initialEdges }));
        setMeta((all) => ({ ...all, [props.instanceId]: props.initialMeta }));
        setSelected((all) => ({ ...all, [props.instanceId]: undefined }));
    }

    // Register the undo/redo restore setter with the central history.
    useEffect(() => {
        const instanceId = props.instanceId;
        return history.registerSetter(WORKFLOW_HISTORY_MODULE_ID, (incoming) => {
            restoreState({ instanceId, state: incoming as WorkflowDesignerState });
        });
    }, [history, props.instanceId, restoreState]);

    // Cleanup on unmount — remove this instance from all keyed atoms.
    useEffect(() => {
        const instanceId = props.instanceId;
        return () => {
            const removeKey = <T,>(all: Record<string, T>): Record<string, T> => {
                const { [instanceId]: _drop, ...rest } = all;
                return rest;
            };
            setNodes(removeKey);
            setEdges(removeKey);
            setMeta(removeKey);
            setSelected(removeKey);
            setRestoreVersion(removeKey);
            setTraceJobId(removeKey);
        };
    }, [props.instanceId, setNodes, setEdges, setMeta, setSelected, setRestoreVersion, setTraceJobId]);

    return <>{props.children}</>;
}
