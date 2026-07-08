import type { IWorkflowNode } from "herp-types";
import type { ISchema } from "../../schemas/ISchema.js";
import type { IWaitState, JobLogLevel } from "./types.js";
import type { JobContext } from "./JobContext.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";

export type NodeTypeGroup = "trigger" | "data" | "logic" | "calculation" | "service" | "utility";

export interface INodeTypeMeta {
    /** Stable registry id referenced by IWorkflowNode.nodeType,
     *  e.g. "workflow/logic/if". Service node types are namespaced by their
     *  service name. */
    id: string;
    group: NodeTypeGroup;
    label: string;
    description?: string;
    icon?: string;
}

export interface INodeExecuteArgs {
    workflow: Workflow;
    node: IWorkflowNode;
    /** Design-time settings (raw, from the workflow snapshot). */
    config: Record<string, unknown>;
    /** Runtime inputs with all {{...}} expressions already resolved. */
    inputs: Record<string, unknown>;
    context: JobContext;
    /** Id of the executing job — user-task nodes persist it so an external
     *  submission can wake exactly this job. */
    jobId: string;
    /** The job's execution identity (runAs or the triggering user). */
    user: User;
    /** True when this execution re-runs a node whose previous run suspended
     *  (the job was woken) — the node must complete instead of parking again. */
    resuming: boolean;
    /** The wake-up payload (user task values, callback body) when this node
     *  is the one the resume targets. */
    resumePayload?: Record<string, unknown>;
    log: (level: JobLogLevel, message: string) => void;
}

/** What a node execution yields: outputs are published immutably under
 *  `nodes.<id>`; `branch` picks which outgoing edges become satisfied
 *  (default "default"); `suspend` parks the job (Phase 4 wakes it). */
export interface INodeOutcome {
    outputs?: Record<string, unknown>;
    branch?: string;
    suspend?: Omit<IWaitState, "nodeId">;
}

export const DEFAULT_BRANCH = "default";

/**
 * A node type: the executable unit a workflow node references by id.
 * Core node types are registered in code (NodeTypeService.init); services
 * deliver descriptors at install time (Phase 5).
 */
export abstract class WorkflowNodeType {
    public abstract readonly meta: INodeTypeMeta;

    /** Named output branches. Edges attach to a branch (plan decision #1). */
    public readonly branches: string[] = [DEFAULT_BRANCH];

    /** Design-time settings schema (drives the designer's config form). */
    public readonly configurationSchema?: ISchema;
    /** Runtime input schema (expression-enabled fields in the designer). */
    public readonly inputSchema?: ISchema;
    /** What the node publishes to `nodes.<id>` (drives downstream pills). */
    public readonly outputSchema?: ISchema;
    /** True when the node accepts arbitrary key/value inputs instead of a
     *  fixed input schema (debug, value, variables, if, switch). The
     *  designer renders a free key/value editor then. */
    public readonly freeformInputs: boolean = false;

    public abstract execute(args: INodeExecuteArgs): Promise<INodeOutcome>;

    /** Serializable descriptor for the designer (node palette, config and
     *  input forms, branch handles, pill discovery). */
    public describe(): INodeTypeDescriptor {
        return {
            ...this.meta,
            branches: this.branches,
            trigger: this instanceof WorkflowTriggerNodeType,
            freeformInputs: this.freeformInputs,
            configurationSchema: this.configurationSchema,
            inputSchema: this.inputSchema,
            outputSchema: this.outputSchema,
        };
    }
}

export interface INodeTypeDescriptor extends INodeTypeMeta {
    branches: string[];
    trigger: boolean;
    freeformInputs: boolean;
    configurationSchema?: ISchema;
    inputSchema?: ISchema;
    outputSchema?: ISchema;
}

/**
 * Trigger node types never execute() — the trigger service evaluates
 * `matches()` against an occurrence and materializes the trigger node as an
 * already-completed node run whose outputs seed `context.trigger`.
 */
export abstract class WorkflowTriggerNodeType extends WorkflowNodeType {
    public async execute(): Promise<INodeOutcome> {
        throw new Error(`Trigger node type ${this.meta.id} is not executable`);
    }
}
