import type { IValues } from "./general.js";


/**
 * How concurrent jobs of the same workflow are handled (per resolved
 * concurrency key when one is configured, else workflow-wide):
 *   - parallel:      unlimited concurrent jobs (default)
 *   - queue:         new jobs wait until the running one finishes (chained)
 *   - cancelRunning: a new job cancels the currently running one
 *   - drop:          new triggers are discarded while a job runs or waits
 */
export type WorkflowConcurrencyPolicy = 'parallel' | 'queue' | 'cancelRunning' | 'drop';

export interface IWorkflowConcurrency {
    policy: WorkflowConcurrencyPolicy;
    /** Expression resolving to a scope key (e.g. the triggering content's hid);
     *  the policy applies per key. Absent = policy applies workflow-wide. */
    key?: string;
}

/** A configured node instance inside a workflow. */
export interface IWorkflowNode {
    /** Unique within the workflow; edges reference it and its outputs are
     *  published to the job context under `nodes.<id>`. */
    id: string;
    /** Hid of the node type (core-registered or delivered by a service). */
    nodeType: string;
    label?: string;
    /** Designer canvas position; ignored by the engine. */
    position?: {
        x: number;
        y: number;
    };
    /** Design-time settings, validated against the node type's configurationSchema. */
    config?: Record<string, unknown>;
    /** Runtime inputs; values may contain {{...}} expressions resolved against
     *  the job context when the node executes. */
    inputs?: Record<string, unknown>;
}

/** A control-flow edge. Data never travels along edges — nodes read from the
 *  job context; edges only decide which node may run next. */
export interface IWorkflowEdge {
    /** Source node id. */
    from: string;
    /** Named output branch of the source node (e.g. an If node exposes
     *  `true`/`false`). Defaults to `default`. */
    fromBranch?: string;
    /** Target node id. */
    to: string;
}

/** A workflow configuration document (`*.workflow.yml`). */
export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** Full tracing: persist per-node input/output snapshots and stream
     *  context deltas to the job SharedDocument. Off = milestone records only. */
    debug?: boolean;
    concurrency?: IWorkflowConcurrency;
    /** Job timeout in seconds of active execution time (suspended/waiting time
     *  is excluded). */
    timeout?: number;
    /** Execution identity: absent = jobs run with the triggering user's
     *  permissions; a user hid runs all jobs as that user. */
    runAs?: string;
    nodes?: IWorkflowNode[];
    edges?: IWorkflowEdge[];
}
