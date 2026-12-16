import type { Edge, Node } from 'reactflow';
import type {
    INodeTypeDescriptor as INodeTypeDescriptorWire,
    IWorkflow,
    IWorkflowJobLogEntryWire,
    IWorkflowJobWire,
    IWorkflowNodeRunWire,
    WorkflowJobStatus,
    WorkflowNodeRunStatus,
    WorkflowNodeTypeGroup,
} from 'herp-types';

/**
 * @file Designer-side view of the shared workflow wire types (herp-types) — the
 * descriptor payload of `GET /api/workflows/nodeTypes` and the job trace
 * records of REST (`/workflows/jobs/:id`) and the live SharedDocument projection
 * (`/workflowJob/<jobId>`). Only designer-LOCAL extras live here (e.g. the
 * durable flags revalidation re-derives node errors from); the wire shapes
 * themselves have one source of truth.
 */

export type NodeTypeGroup = WorkflowNodeTypeGroup;
export type { WorkflowJobStatus, WorkflowNodeRunStatus };

/** The shared wire descriptor plus designer-local flags. */
export interface INodeTypeDescriptor extends INodeTypeDescriptorWire {
    /** True for the designer-local placeholder descriptor of an unresolvable
     *  node type — durable flag so revalidation re-derives the
     *  "Unknown node type" error instead of wiping it. */
    unknown?: boolean;
}

/** The `data` payload of every ReactFlow node on the workflow canvas. */
export interface WorkflowNodeData {
    descriptor: INodeTypeDescriptor;
    config: Record<string, unknown>;
    inputs: Record<string, unknown>;
    /** Node instance label override; falls back to `descriptor.label`. */
    label?: string;
    /** Author note shown on the canvas node — the "why" of this node. */
    comment?: string;
    /** Set once the node was deselected — gates validation-error display. */
    touched?: boolean;
    /** Why the persisted `parent` could not be kept (unknown container or a
     *  parent cycle — hand-edited yml): the node shows and saves on the top
     *  level. Durable so revalidation re-derives the error chip instead of
     *  wiping it; dropped once a move puts the node into a loop. */
    parentError?: string;
    /** Validation problems (schema violations, unknown node type, …). */
    errors?: string[];
}

/** The `data` payload of the empty-state placeholder nodes ("Add trigger" /
 *  "Add action") — render-time overlay only, never part of the designer
 *  store, history or the saved workflow. */
export interface WorkflowPlaceholderData {
    kind: 'trigger' | 'action' | 'loopStart' | 'loopAdd';
    /** Loop overlays: the container the placeholder belongs to. */
    containerId?: string;
}

/** The `data` payload of the edge-drop ghost node (dropping a connection
 *  onto empty canvas): pick materializes the node wired to the dragged
 *  branch, cancel discards the ghost. Render-time overlay like the
 *  placeholders — the callbacks live only in memory. */
export interface WorkflowGhostData {
    filter: (descriptor: INodeTypeDescriptor) => boolean;
    onPick: (descriptor: INodeTypeDescriptor) => void;
    onCancel: () => void;
}

/** The designer state snapshot pushed to / restored from history. */
export interface WorkflowDesignerState {
    nodes: Node<WorkflowNodeData>[];
    edges: Edge[];
    meta: Partial<IWorkflow>;
}

// ── Job trace wire types (shared, see herp-types IWorkflow) ─────────────

/** Statuses whose jobs still change — the trace view joins these live.
 *  `compensating` is transient (the failure sweep is running) and always
 *  followed by a terminal patch. */
export const ACTIVE_JOB_STATUSES: readonly WorkflowJobStatus[] = ['pending', 'running', 'suspended', 'compensating'];

export function isActiveJobStatus(status: WorkflowJobStatus | undefined): boolean {
    return status !== undefined && ACTIVE_JOB_STATUSES.includes(status);
}

export type IWorkflowJobLogEntry = IWorkflowJobLogEntryWire;
export type IWorkflowNodeRun = IWorkflowNodeRunWire;
export type IWorkflowJobRecord = IWorkflowJobWire;
