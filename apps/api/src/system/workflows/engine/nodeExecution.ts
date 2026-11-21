import type { IWorkflowIterationStep, IWorkflowNode } from "herp-types";
import type { INodeRun, IWaitState, JobLogLevel } from "./types.js";
import type { ISubgraphRunner, WorkflowNodeType } from "./NodeType.js";
import type { JobContext } from "./JobContext.js";
import type { TraceSnapshotBudget } from "./jobStateSize.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";
import { DEFAULT_BRANCH } from "./NodeType.js";
import { OMITTED_KEY } from "./jobStateSize.js";
import NodeTypeService from "./NodeTypeService.js";

/**
 * @file One node execution, shared by the main engine loop and the (nested) loop-container
 * subgraph runners: the run record, input resolution, the node type's execute() (with its loop
 * iteration path), output publication to the given context scope and the run's snapshots (the
 * compensation snapshot first, then the trimmed trace copies, which can never fail the run) and
 * its budgeted log messages.
 */

export interface IExecuteNodeOnceArgs {
    workflow: Workflow;
    node: IWorkflowNode;
    context: JobContext;
    user: User;
    jobId: string;
    debug: boolean;
    /** Trims the trace snapshots (debug inputs/outputs, decision inputs) and
     *  log messages — one budget per job execution, shared with the (nested)
     *  subgraph runners. */
    trace: TraceSnapshotBudget;
    attempt: number;
    /** Runner for this node's child subgraph (container nodes only; child
     *  executions receive a nested runner one level deeper). */
    subgraph: ISubgraphRunner;
    /** The loop iterations the execution runs in, outermost first; absent
     *  at top level. */
    iterationPath?: ReadonlyArray<IWorkflowIterationStep>;
    resuming: boolean;
    resumePayload?: Record<string, unknown>;
}

export interface IExecuteNodeOnceResult {
    run: INodeRun;
    suspendState?: Omit<IWaitState, "nodeId">;
    /** The node asked to end the whole job with this status (End node). */
    terminate?: "done" | "cancelled";
    /** The caught error when the execution failed (run.status === "failed").
     *  Returned instead of thrown so the callers can route special errors
     *  (e.g. SubgraphCancelledError) without losing the recorded run. */
    error?: unknown;
}

/**
 * One node execution — the single code path shared by the main engine loop
 * and the SubgraphRunner (loop container children). Builds the run record,
 * resolves the inputs, executes the node type and publishes the outputs to
 * the given context scope.
 *
 * Snapshots: inputs/outputs land on the run only with the job's debug flag —
 * EXCEPT `traceInputs` of decision outcomes (If/While/Switch), which always
 * land as the run's inputs — the trace must show what a decision looked at.
 * Both are trace copies, trimmed by the job's trace budget; the published
 * outputs stay complete. Compensable node types always get their
 * compensation snapshot (needed for compensation: a loop child's
 * publications live in the discarded child scope, so the run is the only
 * undo source) — taken right after execute(), before anything else can
 * fail, so an effect that happened always has its undo data. Trace copies
 * come last and never fail the run: a copy that throws is replaced by a
 * marker. Log messages are trimmed by the same trace budget.
 */
export async function executeNodeOnce(args: IExecuteNodeOnceArgs): Promise<IExecuteNodeOnceResult> {
    const { node, context } = args;
    const run: INodeRun = {
        nodeId: node.id,
        nodeType: node.nodeType,
        attempt: args.attempt,
        status: "done",
        startedAt: new Date(),
        logs: [],
    };
    const log = (level: JobLogLevel, message: string) => {
        run.logs.push({ level, message: traceLogMessage(args.trace, message), at: new Date() });
    };
    let suspendState: Omit<IWaitState, "nodeId"> | undefined;
    let terminate: "done" | "cancelled" | undefined;
    let error: unknown;
    let inputs: Record<string, unknown> | undefined;
    let traceInputs: Record<string, unknown> | undefined;
    let published: Record<string, unknown> | undefined;

    try {
        const nodeType = NodeTypeService.getInstance().getNodeTypeStrict(node.nodeType);
        inputs = context.resolveInputs(node.inputs as Record<string, unknown> | undefined);

        const outcome = await nodeType.execute({
            workflow: args.workflow, node,
            config: (node.config ?? {}) as Record<string, unknown>,
            inputs, context, log,
            user: args.user,
            jobId: args.jobId,
            resuming: args.resuming,
            resumePayload: args.resumePayload,
            subgraph: args.subgraph,
            iterationPath: args.iterationPath,
        });

        // Decision nodes report everything they looked at — always stored
        // (debug-flag independent, like compensation snapshots): the trace
        // must show WHY a branch was taken.
        traceInputs = outcome.traceInputs;

        run.branch = outcome.branch ?? DEFAULT_BRANCH;
        run.status = outcome.suspend ? "suspended" : "done";
        suspendState = outcome.suspend;
        if (!outcome.suspend) { terminate = outcome.terminate; }
        // Publish only on the FINAL run: a suspended node re-executes after
        // the wake-up and must still be able to publish (outputs under
        // nodes.<id> are immutable once written).
        if (!outcome.suspend) {
            const outputs = outcome.outputs ?? {};
            // Always, and first — the effect already happened, its undo data
            // must exist before anything else can fail.
            if (nodeType.compensable) { run.compensation = compensationSnapshotOf(nodeType, outputs, log); }
            context.publishNodeOutputs(node.id, outputs);
            published = outputs;
        }
    } catch (e) {
        run.status = "failed";
        run.error = (e as Error).message;
        error = e;
    }

    // Trace copies last: they can never fail the run. A failing node's
    // inputs are what a debug trace is for.
    if (traceInputs) { run.inputs = traceCopy(args.trace, traceInputs); } else if (args.debug && inputs !== undefined) { run.inputs = traceCopy(args.trace, inputs); }
    if (args.debug && published !== undefined) { run.outputs = traceCopy(args.trace, published); }

    run.endedAt = new Date();
    return { run, suspendState, terminate, error };
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** The node type's compensation snapshot; when that throws, the full outputs
 *  (the default snapshot every compensate() reads) — the undo data of an
 *  effect that happened must never be missing. */
function compensationSnapshotOf(
    nodeType: WorkflowNodeType,
    outputs: Record<string, unknown>,
    log: (level: JobLogLevel, message: string) => void,
): Record<string, unknown> {
    try {
        return nodeType.compensationSnapshot(outputs);
    } catch (e) {
        log("warning", `compensation snapshot failed (${errorMessage(e)}); the full outputs are kept for the undo`);
        return outputs;
    }
}

/** A trimmed trace copy (TraceSnapshotBudget.snapshot); a copy that throws
 *  is replaced by a marker instead of failing the run. */
function traceCopy(trace: TraceSnapshotBudget, value: Record<string, unknown>): Record<string, unknown> {
    try {
        return trace.snapshot(value);
    } catch (e) {
        return { [OMITTED_KEY]: `trace copy failed: ${errorMessage(e)}` };
    }
}

/** A log message trimmed by the trace budget; a trim that throws keeps a
 *  marker instead of failing the node. */
function traceLogMessage(trace: TraceSnapshotBudget, message: string): string {
    try {
        return trace.logMessage(message);
    } catch (e) {
        return `[omitted: log message, trimming failed: ${errorMessage(e)}]`;
    }
}
