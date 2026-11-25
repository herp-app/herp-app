import type { INodeTypeDescriptor as INodeTypeDescriptorShared, IWorkflowIterationStep, IWorkflowNode, WorkflowNodeTypeGroup } from "herp-types";
import { WORKFLOW_DEFAULT_BRANCH } from "herp-types";
import type { ISchema } from "../../schemas/ISchema.js";
import type { IWaitState, JobLogLevel } from "./types.js";
import type { JobContext } from "./JobContext.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";

/**
 * @file Base classes of workflow node types: the meta (incl. the palette sub-group, the container
 * and always-suspends flags), schema and branch declaration, the execute and compensate contracts
 * (incl. the loop iteration path of an execution and naming what a run affected for the leftovers
 * of a job that ended without undoing it), save-time config validation and the serializable
 * designer descriptor (incl. the creation-time `initialConfig` preset).
 */

/** Shared with the wire descriptor (herp-types) — one source of truth. */
export type NodeTypeGroup = WorkflowNodeTypeGroup;

export interface INodeTypeMeta {
    /** Stable registry id referenced by IWorkflowNode.nodeType,
     *  e.g. "workflow/logic/if". App node types are namespaced by their
     *  app name. */
    id: string;
    group: NodeTypeGroup;
    /** Collapsible heading inside the group in the designer palette (e.g.
     *  "Lists"); absent = listed directly under the group. describe()
     *  forwards it with the rest of the meta. */
    subGroup?: string;
    label: string;
    description?: string;
    icon?: string;
}

/**
 * Engine-provided runner for a container node's child subgraph (the nodes
 * with `parent === containerId`). Loop containers (forEach/while) call
 * runIteration once per pass; each run executes the children with the same
 * ready/dead-edge scheduling the main graph uses, against the given child
 * context scope. A child container receives a nested runner of its own (up
 * to WORKFLOW_MAX_CONTAINER_DEPTH levels). Suspending nodes inside a
 * subgraph are not supported — the iteration fails with a clear message.
 */
export interface ISubgraphRunner {
    runIteration(args: { containerId: string; iteration: number; context: JobContext }): Promise<void>;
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
    /** Runner for this node's child subgraph (container nodes only). */
    subgraph: ISubgraphRunner;
    /** The loop passes this execution runs in, outermost first; absent or empty for a top-level
     *  node. The same node runs once per pass, so a side effect must tell the passes apart. Stable
     *  across re-runs after a reclaim (e.g. part of the app node's idempotency key). */
    iterationPath?: ReadonlyArray<IWorkflowIterationStep>;
    log: (level: JobLogLevel, message: string) => void;
}

/** What a compensation call receives: the node's design-time shape plus the
 *  compensation snapshot of its run — everything needed to undo the effect
 *  (e.g. delete the record the run created). */
export interface ICompensateArgs {
    workflow: Workflow;
    node: IWorkflowNode;
    config: Record<string, unknown>;
    /** The run's compensation snapshot (compensationSnapshot of the outputs
     *  this node published; the full outputs for runs persisted before). */
    outputs: Record<string, unknown>;
    context: JobContext;
    user: User;
    jobId: string;
    log: (level: JobLogLevel, message: string) => void;
}

/** What a node execution yields: outputs are published immutably under
 *  `nodes.<id>`; `branch` picks which outgoing edges become satisfied
 *  (default "default"); `suspend` parks the job until a user task, a
 *  delay or a resume call wakes it. */
export interface INodeOutcome {
    outputs?: Record<string, unknown>;
    branch?: string;
    suspend?: Omit<IWaitState, "nodeId">;
    /** Ends the WHOLE job after this run (End node): the engine finishes the
     *  job with this status instead of scheduling further nodes. Cancelled
     *  terminations never compensate (same rule as external cancellation):
     *  effects of earlier runs stay as the job's leftovers. */
    terminate?: "done" | "cancelled";
    /** Everything a decision node looked at (condition context paths /
     *  computed expression keys → observed values). Stored as the run's
     *  `inputs` snapshot UNCONDITIONALLY — the trace must show WHY a branch
     *  was taken, debug flag or not (mirrors the always-on compensation
     *  snapshots); trimmed by the job's trace budget. */
    traceInputs?: Record<string, unknown>;
}

/** Shared wire constant (herp-types) — re-exported as the engine's import site. */
export const DEFAULT_BRANCH = WORKFLOW_DEFAULT_BRANCH;

/**
 * A node type: the executable unit a workflow node references by id.
 * Core node types are registered in code (NodeTypeService.init); apps
 * deliver descriptors at install time.
 */
export abstract class WorkflowNodeType {
    public abstract readonly meta: INodeTypeMeta;

    /** Named output branches. Edges attach to a branch. */
    public readonly branches: string[] = [DEFAULT_BRANCH];

    /** Design-time settings schema (drives the designer's config form). */
    public readonly configurationSchema?: ISchema;
    /** Runtime input schema (expression-enabled fields in the designer). */
    public readonly inputSchema?: ISchema;
    /** What the node publishes to `nodes.<id>` (drives downstream pills). */
    public readonly outputSchema?: ISchema;
    /** Outputs whose fields a `schema` setting defines (output key → config
     *  key): the designer types them with the configured fields. */
    public readonly outputSchemaFrom?: Record<string, string>;
    /** True when the node accepts arbitrary key/value inputs instead of a
     *  fixed input schema (debug, value, variables, if, switch). The
     *  designer renders a free key/value editor then. */
    public readonly freeformInputs: boolean = false;

    /** True when the node type can undo its effect after a job failure
     *  (best-effort compensation, no ACID: a failed job whose done nodes
     *  compensated successfully finishes as `compensated`). For now only the
     *  Create-content node is compensable. */
    public readonly compensable: boolean = false;

    /** True for loop containers (forEach/while): the designer renders them
     *  as a group node child nodes can be placed into (`IWorkflowNode.parent`)
     *  and the engine runs their child subgraph through the SubgraphRunner. */
    public readonly container: boolean = false;

    /** True for purely structural nodes (comment boxes): the engine never
     *  schedules them, edges cannot touch them, the designer renders them
     *  behind the regular nodes. */
    public readonly decorative: boolean = false;

    /** True when the node can only complete by suspending the job (user
     *  tasks, delays). Loop bodies never suspend, so WorkflowConfigService
     *  refuses such nodes inside containers at save. Node types that MAY
     *  suspend (app nodes going async) stay false — the subgraph runner
     *  fails such an iteration at runtime. */
    public readonly alwaysSuspends: boolean = false;

    /** Environment requirements in `workflow.<metaKey>` form (e.g.
     *  `workflow.runAs`). The designer shows an error chip while unmet;
     *  the runtime keeps enforcing its own guards. */
    public readonly requires: string[] = [];

    /** Canvas config summary: template lines with `{config.<key>}` /
     *  `{inputs.<key>}` tokens the designer resolves against the LIVE node
     *  values (e.g. "{config.bundle}/{config.entity}"). Lines whose tokens
     *  are all empty are dropped by the designer. */
    public readonly summary?: string[];

    /** Config a node of this type starts with when the designer adds it
     *  (applied at creation only, never to absent keys of saved nodes — use
     *  it instead of a field `defaultValue` when a new preset must not
     *  change the behaviour of existing nodes). */
    public readonly initialConfig?: Record<string, unknown>;

    public abstract execute(args: INodeExecuteArgs): Promise<INodeOutcome>;

    /**
     * Save-time validation of ONE configured node of this type. Called by
     * WorkflowConfigService for every node before persisting (create AND
     * update) — throw with an actionable message to reject the save.
     * `workflow` carries the full candidate document for cross-node checks
     * (e.g. keyed triggers). Authoring feedback only: the runtime keeps
     * enforcing its own guards. Base implementation accepts everything.
     */
    public validateConfig(_node: IWorkflowNode, _workflow: Workflow): void {}

    /** Undo this node's effect. Called by the engine on a failed job for
     *  every run of a compensable node type that is done or carries its
     *  compensation snapshot (loop children included, reverse execution
     *  order). Override together with `compensable = true`; the base
     *  implementation refuses. */
    public async compensate(_args: ICompensateArgs): Promise<void> {
        throw new Error(`Node type ${this.meta.id} is not compensable`);
    }

    /** What the engine stores on every run of a compensable type right after
     *  execute() for a later compensate() call (its `outputs` argument). It
     *  is kept on the job document for each run — loop iterations included —
     *  and never trimmed, so override it to keep only the identifiers the
     *  undo needs. Default: the full outputs — also what the engine keeps
     *  when an override throws. */
    public compensationSnapshot(outputs: Record<string, unknown>): Record<string, unknown> {
        return outputs;
    }

    /** What a run of this type affected, read from its compensation snapshot
     *  — named in the leftovers of a job that ended without undoing the run
     *  (cancelled, or crashed while running; jobLeftovers.ts), e.g. the hid of
     *  the record it created. Default: nothing beyond the node itself. */
    public compensationTarget(_compensation: Record<string, unknown>): string | undefined {
        return undefined;
    }

    /** Serializable descriptor for the designer (node palette, config and
     *  input forms, branch handles, pill discovery). */
    public describe(): INodeTypeDescriptor {
        return {
            ...this.meta,
            branches: this.branches,
            trigger: this instanceof WorkflowTriggerNodeType,
            freeformInputs: this.freeformInputs,
            compensable: this.compensable,
            container: this.container,
            alwaysSuspends: this.alwaysSuspends,
            decorative: this.decorative,
            requires: this.requires,
            summary: this.summary,
            ...(this.initialConfig ? { initialConfig: this.initialConfig } : {}),
            configurationSchema: this.configurationSchema,
            inputSchema: this.inputSchema,
            outputSchema: this.outputSchema,
            ...(this.outputSchemaFrom ? { outputSchemaFrom: this.outputSchemaFrom } : {}),
        };
    }
}

/** The shared wire descriptor (herp-types) with the schema fields narrowed
 *  to the API's richer runtime ISchema (override-keys pattern — the shape on
 *  the wire stays identical). */
export interface INodeTypeDescriptor extends Omit<INodeTypeDescriptorShared, "configurationSchema" | "inputSchema" | "outputSchema"> {
    configurationSchema?: ISchema;
    inputSchema?: ISchema;
    outputSchema?: ISchema;
}

/**
 * Trigger node types never execute() — the trigger app evaluates
 * `matches()` against an occurrence and materializes the trigger node as an
 * already-completed node run whose outputs seed `context.trigger`.
 */
export abstract class WorkflowTriggerNodeType extends WorkflowNodeType {
    public async execute(): Promise<INodeOutcome> {
        throw new Error(`Trigger node type ${this.meta.id} is not executable`);
    }
}
