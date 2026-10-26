import type { IWorkflowEdge, IWorkflowNode } from "herp-types";
import type { INodeRun } from "./types.js";
import type { ISubgraphRunner } from "./NodeType.js";
import type { JobContext } from "./JobContext.js";
import type { TraceSnapshotBudget } from "./jobStateSize.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";
import { DEFAULT_BRANCH } from "./NodeType.js";
import { executeNodeOnce } from "./nodeExecution.js";
import { nextReadyNode, stuckNodes } from "./scheduler.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file Runs a loop container's child subgraph, one iteration per call, with the main graph's
 * scheduling against the iteration's child scope; child runs join the job trace, and each child
 * learns which pass it runs in.
 */

/** Thrown when a subgraph aborts because the job's cancellation was
 *  requested — Engine.executeJob catches it and finishes the job as
 *  `cancelled` (not `failed`). */
export class SubgraphCancelledError extends Error {
    constructor() {
        super("Job cancellation was requested — loop container aborted between iterations");
    }
}

/** Virtual "trigger" of a subgraph iteration: children without incoming
 *  sibling edges start immediately, seeded — exactly like the main graph's
 *  fired trigger — by a synthetic done-run whose outgoing edges point at the
 *  roots. Never recorded in the job trace. */
const VIRTUAL_START_ID = "__subgraph_start__";
const VIRTUAL_START_NODE_TYPE = "workflow/internal/subgraphStart";

/** Graph derivations of one container's subgraph — computed once per
 *  container and reused across iterations (they only depend on the immutable
 *  workflow snapshot). */
interface ISubgraph {
    allNodes: IWorkflowNode[];
    allEdges: IWorkflowEdge[];
    nodesById: Map<string, IWorkflowNode>;
}

/**
 * Runs the child nodes of a container node (nodes with `parent ===
 * containerId`) with the SAME ready/dead-edge scheduling the main engine
 * loop uses, restricted to the children and their sibling edges. One
 * runIteration call = one loop pass against the given child context scope.
 *
 * Contracts (loop containers, plan decision 3):
 *   - Child runs are appended to the job trace via recordRun with their REAL
 *     node id plus structured `containerId`/`iteration` fields — the main
 *     scheduler ignores runs carrying a containerId, so child runs never
 *     satisfy top-level edges.
 *   - Suspending nodes inside a subgraph are NOT supported: a child outcome
 *     with `suspend` fails the iteration (and thus the container) with a
 *     clear message — a parked job could not restore child-scope state.
 *   - Child-scope state is never persisted: a crash mid-loop re-executes the
 *     whole container on resume (best effort, consistent with the
 *     compensation model).
 *   - shouldAbort is polled between iterations (start of each runIteration);
 *     a requested cancellation raises SubgraphCancelledError, which the
 *     engine routes into the cancelled finish.
 *   - The job deadline is checked between iterations too — a timed-out job
 *     must fail its container instead of looping past the timeout window.
 */
export class SubgraphRunner implements ISubgraphRunner {

    private readonly _args: {
        workflow: Workflow;
        user: User;
        jobId: string;
        debug: boolean;
        /** The job execution's trace budget — child snapshots count against
         *  the same budget as the main graph's. */
        trace: TraceSnapshotBudget;
        /** Epoch ms after which the job counts as timed out (undefined = no
         *  timeout). Handed in by the engine so containers observe the SAME
         *  window the main loop enforces between nodes. */
        deadline?: number;
        /** Appends a child run (real node id + containerId/iteration) to the
         *  job trace. */
        recordRun: (run: INodeRun) => void;
        /** Cancellation poll — true aborts before the next iteration. */
        shouldAbort: () => Promise<boolean>;
    };

    /** Per-container graph derivations, memoized across iterations. */
    private readonly _subgraphs = new Map<string, ISubgraph>();

    constructor(args: {
        workflow: Workflow;
        user: User;
        jobId: string;
        debug: boolean;
        trace: TraceSnapshotBudget;
        deadline?: number;
        recordRun: (run: INodeRun) => void;
        shouldAbort: () => Promise<boolean>;
    }) {
        this._args = args;
    }

    public async runIteration({ containerId, iteration, context }: {
        containerId: string;
        iteration: number;
        context: JobContext;
    }): Promise<void> {
        if (await this._args.shouldAbort()) throw new SubgraphCancelledError();
        if (this._args.deadline !== undefined && Date.now() > this._args.deadline) {
            throw new Error("Job timed out — loop container aborted between iterations");
        }

        const { allNodes, allEdges, nodesById } = this._subgraph(containerId);
        const seededAt = new Date();
        const nodeRuns: INodeRun[] = [{
            nodeId: VIRTUAL_START_ID, nodeType: VIRTUAL_START_NODE_TYPE, attempt: 1,
            status: "done", branch: DEFAULT_BRANCH, startedAt: seededAt, endedAt: seededAt, logs: [],
        }];

        for (;;) {
            const next = nextReadyNode(allNodes, allEdges, nodeRuns, nodesById);
            if (!next) {
                const stuck = stuckNodes(allNodes, allEdges, nodeRuns, nodesById);
                if (stuck.length > 0) {
                    throw new Error(`Subgraph nodes can never become ready (cycle or unsatisfiable join): ${stuck.join(", ")}`);
                }
                return;
            }

            const run = await this._executeChildNode(next, context, nodeRuns, { containerId, index: iteration });
            nodeRuns.push(run);
            this._args.recordRun({ ...run, containerId, iteration });

            if (run.status === "suspended") {
                throw new Error(`Node "${next.id}" tried to suspend — suspending nodes inside loop containers are not supported`);
            }
            if (run.status === "failed") {
                throw new Error(`Node "${next.id}" failed in iteration ${iteration}: ${run.error}`);
            }
        }
    }

    /** Derive (once per container) the subgraph the scheduler runs: the
     *  children, their sibling edges, and the seeded virtual start node
     *  whose outgoing edges point at the roots. */
    private _subgraph(containerId: string): ISubgraph {
        const memoized = this._subgraphs.get(containerId);
        if (memoized) return memoized;

        const children = this._args.workflow.nodes.filter(n => n.parent === containerId);
        if (children.some(n => n.id === VIRTUAL_START_ID)) {
            throw new Error(`Child node id "${VIRTUAL_START_ID}" is reserved for the subgraph runner`);
        }
        const childIds = new Set(children.map(n => n.id));
        const siblingEdges = this._args.workflow.edges.filter(e => childIds.has(e.from) && childIds.has(e.to));

        // Roots (no incoming sibling edge) start immediately — modelled as
        // targets of the seeded virtual start so the shared scheduler applies
        // unchanged.
        const roots = children.filter(n => !siblingEdges.some(e => e.to === n.id));
        const virtualStart: IWorkflowNode = { id: VIRTUAL_START_ID, nodeType: VIRTUAL_START_NODE_TYPE };
        const allNodes = [virtualStart, ...children];
        const allEdges = [
            ...roots.map(root => ({ from: VIRTUAL_START_ID, to: root.id })),
            ...siblingEdges,
        ];
        const subgraph: ISubgraph = { allNodes, allEdges, nodesById: new Map(allNodes.map(n => [n.id, n])) };
        this._subgraphs.set(containerId, subgraph);
        return subgraph;
    }

    /** Mirror of the engine's node execution against the child scope (shared
     *  executeNodeOnce): no resume channel (subgraphs never suspend),
     *  publications go to the child context, nested subgraphs are rejected
     *  (the config gate already refuses nested containers). */
    private async _executeChildNode(
        node: IWorkflowNode,
        context: JobContext,
        nodeRuns: INodeRun[],
        iteration: { containerId: string; index: number },
    ): Promise<INodeRun> {
        const { run, error } = await executeNodeOnce({
            workflow: this._args.workflow,
            node, context,
            user: this._args.user,
            jobId: this._args.jobId,
            debug: this._args.debug,
            trace: this._args.trace,
            attempt: nodeRuns.filter(r => r.nodeId === node.id).length + 1,
            subgraph: rejectNestedSubgraph,
            iteration,
            resuming: false,
            resumePayload: undefined,
        });
        if (error instanceof SubgraphCancelledError) throw error;
        if (error !== undefined) {
            consoleError(`Workflow job ${this._args.jobId}: subgraph node "${node.id}" failed`, error);
        }
        return run;
    }
}

/** Subgraph runner handed to CHILD nodes: nesting is unsupported (the config
 *  gate rejects nested containers; this is the runtime backstop). */
const rejectNestedSubgraph: ISubgraphRunner = {
    runIteration: () => Promise.reject(new Error("nested containers are not supported")),
};
