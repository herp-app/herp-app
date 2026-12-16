import type { IWorkflowIterationStep, IWorkflowJobLeftovers, IWorkflowJobSummaryWire, WorkflowJobLogLevel, WorkflowJobStatus, WorkflowNodeRunStatus, WorkflowPriority } from "herp-types";
import type { IWorkflow } from "../Workflow.js";

/**
 * @file Engine-internal job model: the persisted `workflow__jobs` record (incl. its priority), its
 * node runs (the trace, incl. the loop iteration path of child runs), the layered job context, the
 * wait state of a suspended job and the leftovers of an incomplete compensation (or of a job cancelled or
 * crashed after taking effect), and the job summary of the run list. Size limits of what a job stores:
 * jobStateSize.ts.
 */

/** Single source of truth is herp-types (shared with the REST enum and the
 *  web app). `compensating` = fenced transition while the engine undoes done
 *  nodes of a failed job; `compensated` = the job failed AND at least one
 *  done node's effect was successfully undone (best-effort compensation;
 *  `error` stays set). */
export type JobStatus = WorkflowJobStatus;

/** `cancelled` marks a loop container aborted because the job's cancellation
 *  was requested mid-loop (not a node failure). */
export type NodeRunStatus = WorkflowNodeRunStatus;

export type JobLogLevel = WorkflowJobLogLevel;

export interface IJobLogEntry {
    level: JobLogLevel;
    message: string;
    at: Date;
}

/** One execution record per executed node — the trace and (via the job
 *  context) the resume source. Data snapshots only with the workflow's debug
 *  flag, trimmed to the trace budget (jobStateSize.ts);
 *  milestone fields are always recorded. */
export interface INodeRun {
    nodeId: string;
    nodeType: string;
    attempt: number;
    status: NodeRunStatus;
    /** Branch the node released (edges with this fromBranch become satisfied). */
    branch?: string;
    /** Loop child runs only: the INNERMOST container this run executed
     *  under. The main scheduler ignores runs carrying a containerId — child
     *  runs never satisfy top-level edges. */
    containerId?: string;
    /** Loop child runs only: the 0-based iteration of the innermost container pass. */
    iteration?: number;
    /** Loop child runs only: every enclosing loop level, outermost first
     *  (e.g. positions[3] → steps[2]); the last step repeats
     *  containerId/iteration. */
    iterationPath?: IWorkflowIterationStep[];
    startedAt: Date;
    endedAt?: Date;
    error?: string;
    logs: IJobLogEntry[];
    /** Resolved inputs snapshot — debug flag only; decision nodes always
     *  store what they looked at here. Trimmed (trace budget). */
    inputs?: Record<string, unknown>;
    /** Outputs snapshot — debug flag only. Trimmed (trace budget): a copy for
     *  the trace view, downstream nodes read `context.nodes`. Runs persisted
     *  before the compensation field carry the undo data here. */
    outputs?: Record<string, unknown>;
    /** What compensate() needs to undo this run — ALWAYS recorded on done runs
     *  of compensable node types (loop child publications live in the
     *  discarded child scope, so this is the only undo source), right after
     *  execute(): a run that failed afterwards keeps it and is undone too.
     *  Never trimmed; the node type keeps it to identifiers
     *  (compensationSnapshot). */
    compensation?: Record<string, unknown>;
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
 *  external callback, correlation). */
export interface IWaitState {
    nodeId: string;
    reason: "userTask" | "delay" | "callback" | "correlation";
    /** Correlation token an external resume call must present. */
    token?: string;
    /** For delays: when the job becomes claimable again. */
    wakeAt?: Date;
    payload?: Record<string, unknown>;
}

/** A job as the run list shows it (JobStore.listSummaries): the wire summary with the dates the
 *  store reads, before JSON turns them into strings. */
export type IWorkflowJobSummary = Omit<IWorkflowJobSummaryWire, "waitState" | "compensationResolvedAt" | "createdAt" | "updatedAt" | "startedAt" | "endedAt"> & {
    waitState?: { nodeId: string; reason: string; wakeAt?: Date };
    compensationResolvedAt?: Date;
    createdAt: Date;
    updatedAt: Date;
    startedAt?: Date;
    endedAt?: Date;
};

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
    /** When the runner claims the job: background jobs only while no normal job waits, and never
     *  in the last runner slot. Its workflow's priority, else background when a background job
     *  caused it. Absent on jobs stored before priorities existed = normal. */
    priority?: WorkflowPriority;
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
     *  (the app answered faster than the suspend was persisted). Buffered
     *  with its token; suspend() applies it atomically when the token matches
     *  the persisted wait state. */
    earlyResume?: {
        token: string;
        payload: Record<string, unknown>;
    };
    claimedBy?: string;
    claimHeartbeat?: Date;
    error?: string;
    /** The compensation sweep of this failed job could not undo everything (an
     *  undo threw, its node type is gone, or the runner died mid-sweep), or the
     *  job ended without any undo after compensable runs took effect (cancelled,
     *  or crashed while running — see `leftovers`): records it created may still
     *  exist. Until an admin resolves it, the job blocks its once-per-record
     *  trigger like a done run and retention keeps it. */
    compensationIncomplete?: boolean;
    /** Cancelled or crashed after taking effect: the effects no undo ran over
     *  (jobLeftovers.ts). Set together with compensationIncomplete. */
    leftovers?: IWorkflowJobLeftovers;
    /** An admin checked what an incomplete compensation left behind (resolveJob). */
    compensationResolvedAt?: Date;
    compensationResolvedByHid?: string;
    createdAt: Date;
    updatedAt: Date;
    startedAt?: Date;
    endedAt?: Date;
}
