import type { IWorkflow } from "../Workflow.js";

export type JobStatus = "pending" | "running" | "suspended" | "done" | "failed" | "cancelled";

export type NodeRunStatus = "done" | "failed" | "suspended";

export type JobLogLevel = "info" | "warning" | "error";

export interface IJobLogEntry {
    level: JobLogLevel;
    message: string;
    at: Date;
}

/** One execution record per executed node — the trace and (via the job
 *  context) the resume source. Data snapshots only with the workflow's debug
 *  flag (plan decision #8); milestone fields are always recorded. */
export interface INodeRun {
    nodeId: string;
    nodeType: string;
    attempt: number;
    status: NodeRunStatus;
    /** Branch the node released (edges with this fromBranch become satisfied). */
    branch?: string;
    startedAt: Date;
    endedAt?: Date;
    error?: string;
    logs: IJobLogEntry[];
    /** Resolved inputs snapshot — debug flag only. */
    inputs?: Record<string, unknown>;
    /** Outputs snapshot — debug flag only (outputs always live in context.nodes). */
    outputs?: Record<string, unknown>;
}

/** The layered job context. Node outputs under `nodes.<id>` are immutable
 *  once written; `vars` is the only mutable area (written via the Variables
 *  node). Resume rebuilds everything from this persisted structure. */
export interface IJobContext {
    trigger: Record<string, unknown>;
    nodes: Record<string, Record<string, unknown>>;
    vars: Record<string, unknown>;
    workflow: Record<string, unknown>;
    currentUser?: { id: string; name: string };
}

/** Why a suspended job sleeps and what wakes it up (user task, delay,
 *  external callback…). Fully used from Phase 4; the engine persists it now
 *  so the job model never needs remodeling. */
export interface IWaitState {
    nodeId: string;
    reason: "userTask" | "delay" | "callback" | "correlation";
    /** Correlation token an external resume call must present. */
    token?: string;
    /** For delays: when the job becomes claimable again. */
    wakeAt?: Date;
    payload?: Record<string, unknown>;
}

export interface IWorkflowJobRecord {
    _id: string;
    /** Full copy of the workflow definition at job creation — the yml may
     *  change while the job sleeps; jobs never re-read the config. */
    workflowSnapshot: IWorkflow;
    workflowHid: string;
    workflowName: string;
    bundle: string;
    status: JobStatus;
    /** Resolved concurrency key (policy applies per key), if configured. */
    concurrencyKey?: string;
    context: IJobContext;
    nodeRuns: INodeRun[];
    waitState?: IWaitState;
    /** Hid of the user whose permissions the job runs with. */
    runAsHid?: string;
    /** Hid of the user that caused the trigger (audit; equals runAsHid when
     *  the workflow has no fixed runAs). */
    triggeredByHid?: string;
    debug: boolean;
    timeoutSeconds?: number;
    cancellationRequested?: boolean;
    /** One-shot resume delivery: set when a suspended job is woken, consumed
     *  by the re-execution of the waiting node and cleared with the next
     *  persisted progress. */
    resume?: {
        nodeId: string;
        payload: Record<string, unknown>;
    };
    /** A resume callback that arrived while the job was still `running`
     *  (the service answered faster than the suspend was persisted). Buffered
     *  with its token; suspend() applies it atomically when the token matches
     *  the persisted wait state. */
    earlyResume?: {
        token: string;
        payload: Record<string, unknown>;
    };
    claimedBy?: string;
    claimHeartbeat?: Date;
    error?: string;
    createdAt: Date;
    updatedAt: Date;
    startedAt?: Date;
    endedAt?: Date;
}
