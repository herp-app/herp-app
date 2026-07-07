import type { Edge, Node } from 'reactflow';
import type { ISchema, IWorkflow } from 'herp-types';

/**
 * Designer-side mirror of the backend's node-type descriptor wire format
 * (`GET /api/workflows/nodeTypes`, see apps/api NodeType.ts). Kept local to
 * the web app on purpose — the descriptor is an API payload, not a shared
 * config document type.
 */

export type NodeTypeGroup = 'trigger' | 'data' | 'logic' | 'calculation' | 'service' | 'utility';

export interface INodeTypeDescriptor {
    /** Stable registry id referenced by `IWorkflowNode.nodeType`,
     *  e.g. `workflow/logic/if`. */
    id: string;
    group: NodeTypeGroup;
    label: string;
    description?: string;
    /** Material icon name. */
    icon?: string;
    /** Named output branches (edges attach to a branch). If: ["true","false"],
     *  most others: ["default"]. Switch handles are derived from the node's
     *  own config instead — see `branchesOf`. */
    branches: string[];
    /** Triggers have no input handle and accept no incoming edges. */
    trigger: boolean;
    /** True: the node takes arbitrary key/value inputs (debug, value,
     *  variables, if, switch) — the designer renders a key/value editor
     *  instead of a schema-driven inputs form. */
    freeformInputs: boolean;
    configurationSchema?: ISchema;
    inputSchema?: ISchema;
    outputSchema?: ISchema;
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
    /** Set once the node was deselected — gates validation-error display. */
    touched?: boolean;
    /** Validation problems (schema violations, unknown node type, …). */
    errors?: string[];
}

/** The designer state snapshot pushed to / restored from history. */
export interface WorkflowDesignerState {
    nodes: Node<WorkflowNodeData>[];
    edges: Edge[];
    meta: Partial<IWorkflow>;
}
