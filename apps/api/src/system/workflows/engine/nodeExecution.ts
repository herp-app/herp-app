import type { IWorkflowNode } from "herp-types";
import type { INodeRun, IWaitState, JobLogLevel } from "./types.js";
import type { ISubgraphRunner } from "./NodeType.js";
import type { JobContext } from "./JobContext.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";
import { DEFAULT_BRANCH } from "./NodeType.js";
import NodeTypeService from "./NodeTypeService.js";

/**
 * @file One execution of one workflow node, shared by the main engine loop and the loop
 * containers' subgraph runner: resolves the inputs, calls the node type, records the run and
 * publishes the outputs.
 */

export interface IExecuteNodeOnceArgs {
    workflow: Workflow;
    node: IWorkflowNode;
    context: JobContext;
    user: User;
    jobId: string;
    debug: boolean;
    attempt: number;
    /** Runner for this node's child subgraph (container nodes only; child
     *  executions receive a rejecting stub — nesting is unsupported). */
    subgraph: ISubgraphRunner;
    /** The loop pass a child node runs in (subgraph runner only). */
    iteration?: { containerId: string; index: number };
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
 * EXCEPT outputs of compensable node types, which are always snapshotted
 * (needed for compensation: a loop child's publications live in the
 * discarded child scope, so the run snapshot is the only undo source), and
 * EXCEPT `traceInputs` of decision outcomes (If/While/Switch), which always
 * land as the run's inputs — the trace must show what a decision looked at.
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
        run.logs.push({ level, message, at: new Date() });
    };
    let suspendState: Omit<IWaitState, "nodeId"> | undefined;
    let terminate: "done" | "cancelled" | undefined;
    let error: unknown;

    try {
        const nodeType = NodeTypeService.getInstance().getNodeTypeStrict(node.nodeType);
        const inputs = context.resolveInputs(node.inputs as Record<string, unknown> | undefined);
        if (args.debug) run.inputs = inputs;

        const outcome = await nodeType.execute({
            workflow: args.workflow, node,
            config: (node.config ?? {}) as Record<string, unknown>,
            inputs, context, log,
            user: args.user,
            jobId: args.jobId,
            resuming: args.resuming,
            resumePayload: args.resumePayload,
            subgraph: args.subgraph,
            iteration: args.iteration,
        });

        // Decision nodes report everything they looked at — always stored
        // (debug-flag independent, like compensable output snapshots): the
        // trace must show WHY a branch was taken.
        if (outcome.traceInputs) run.inputs = outcome.traceInputs;

        run.branch = outcome.branch ?? DEFAULT_BRANCH;
        run.status = outcome.suspend ? "suspended" : "done";
        suspendState = outcome.suspend;
        if (!outcome.suspend) terminate = outcome.terminate;
        // Publish only on the FINAL run: a suspended node re-executes after
        // the wake-up and must still be able to publish (outputs under
        // nodes.<id> are immutable once written).
        if (!outcome.suspend) {
            const outputs = outcome.outputs ?? {};
            context.publishNodeOutputs(node.id, outputs);
            // Always snapshot compensable outputs — needed for compensation.
            if (args.debug || nodeType.compensable) run.outputs = outputs;
        }
    } catch (e) {
        run.status = "failed";
        run.error = (e as Error).message;
        error = e;
    }
    run.endedAt = new Date();
    return { run, suspendState, terminate, error };
}
