import type { IWorkflowEdge, IWorkflowIterationStep, IWorkflowNode } from "herp-types";
import type { INodeRun } from "./types.js";
import type { ISubgraphRunner } from "./NodeType.js";
import type { JobContext } from "./JobContext.js";
import type { TraceSnapshotBudget } from "./jobStateSize.js";
import type Workflow from "../Workflow.js";
import type User from "../../user/User.js";
import { formatWorkflowIterationPath, WORKFLOW_MAX_CONTAINER_DEPTH } from "herp-types";
import { DEFAULT_BRANCH } from "./NodeType.js";
import { executeNodeOnce } from "./nodeExecution.js";
import { nextReadyNode, stuckNodes } from "./scheduler.js";
import { MAX_LOOP_BODY_EXECUTIONS_PER_JOB, MAX_LOOP_ITERATIONS_PER_JOB } from "./nodes/loopSupport.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file Runs the body of a loop container (its child nodes) once per iteration with the main
 * scheduler's ready/dead-edge semantics against the iteration's child scope. Child containers get
 * a nested runner one level deeper (up to WORKFLOW_MAX_CONTAINER_DEPTH levels); every child learns
 * its full iteration path and joins the job trace with it, all levels share the job's trace budget
 * and one per-job budget of body node executions and iterations, and cancellation and the job
 * deadline are polled between iterations at every level.
 */

/** Thrown when a subgraph aborts because the job's cancellation was
 *  requested — Engine.executeJob catches it and finishes the job as
 *  `cancelled` (not `failed`). Every enclosing level records its container
 *  run as cancelled and passes the error on. */
export class SubgraphCancelledError extends Error {
    constructor() {
        super("Job cancellation was requested — loop container aborted between iterations");
    }
}

/** A loop failure whose message already names where it happened (a failed
 *  or suspending body node with its iteration path, the exhausted execution
 *  budget, the job deadline, the depth backstop). Enclosing levels pass it
 *  on unchanged instead of wrapping it once per level, so the job error
 *  reads `Node "<top-level container>" failed: <innermost cause>`. */
export class SubgraphFailedError extends Error {}

/**
 * Per-job loop budget — all nesting levels and all containers of the job
 * together. One instance per job execution, with two counters:
 *   - body node executions (MAX_LOOP_BODY_EXECUTIONS_PER_JOB), seeded with
 *     the child runs already persisted (containers that completed before a
 *     suspend or a reclaim), so that cap holds across claims. A container's
 *     partial runs from a crashed claim were never persisted and do not count.
 *   - iterations (MAX_LOOP_ITERATIONS_PER_JOB), empty passes included —
 *     counted per claim, since an empty pass leaves no trace record to seed
 *     from.
 */
export class LoopExecutionBudget {

    private _executions: number;
    private _iterations = 0;

    constructor(persistedExecutions: number) {
        this._executions = persistedExecutions;
    }

    /** Count one body node execution — refuses (before the node runs) once the cap is reached. */
    public consumeExecution(): void {
        if (this._executions >= MAX_LOOP_BODY_EXECUTIONS_PER_JOB) {
            throw new SubgraphFailedError(`Workflow job exceeded the limit of ${MAX_LOOP_BODY_EXECUTIONS_PER_JOB} `
                + "loop body node executions (all loop levels together) — refusing to continue (no silent cap)");
        }
        this._executions++;
    }

    /** Count one loop iteration, whether or not its body executes a node —
     *  refuses (before the pass starts) once the cap is reached. */
    public consumeIteration(): void {
        if (this._iterations >= MAX_LOOP_ITERATIONS_PER_JOB) {
            throw new SubgraphFailedError(`Workflow job exceeded the limit of ${MAX_LOOP_ITERATIONS_PER_JOB} `
                + "loop iterations (all loop levels together, empty loop bodies included) — refusing to continue "
                + "(no silent cap)");
        }
        this._iterations++;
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

/** What every runner of one top-level container shares, nested ones included. */
interface ISubgraphRunnerArgs {
    workflow: Workflow;
    user: User;
    jobId: string;
    debug: boolean;
    /** The job execution's trace budget — child snapshots and log messages of
     *  every nesting level count against the same budget as the main graph's. */
    trace: TraceSnapshotBudget;
    /** Epoch ms after which the job counts as timed out (undefined = no
     *  timeout). Handed in by the engine so containers observe the SAME
     *  window the main loop enforces between nodes. */
    deadline?: number;
    /** Appends a child run (real node id + containerId/iteration/iterationPath)
     *  to the job trace — the flat trace of all levels. */
    recordRun: (run: INodeRun) => void;
    /** Cancellation poll — true aborts before the next iteration. */
    shouldAbort: () => Promise<boolean>;
    /** The job's loop budget of body executions and iterations (all levels). */
    budget: LoopExecutionBudget;
}

/**
 * Runs the child nodes of a container node (nodes with `parent ===
 * containerId`) with the SAME ready/dead-edge scheduling the main engine
 * loop uses, restricted to the children and their sibling edges. One
 * runIteration call = one loop pass against the given child context scope.
 *
 * Contracts (loop containers, plan decision 3; nesting, manufacturing
 * phase 1):
 *   - Child runs are appended to the job trace via recordRun with their REAL
 *     node id plus structured fields: `containerId`/`iteration` of the
 *     innermost level and the full `iterationPath` (outermost first). The
 *     main scheduler ignores runs carrying a containerId, so child runs never
 *     satisfy top-level edges. A nested container's own run is recorded
 *     after its children (execution order), like a top-level container's.
 *   - A child container gets a nested runner whose iterations extend this
 *     iteration's path; more than WORKFLOW_MAX_CONTAINER_DEPTH levels fail
 *     (the save gate refuses them first — this is the backstop for
 *     hand-edited ymls).
 *   - Every child execution and every iteration (an empty pass included) at
 *     every level consumes the job's shared LoopExecutionBudget; an
 *     exhausted budget fails the job loudly. Trace snapshots and log
 *     messages of every level are trimmed by the job's one trace budget.
 *   - Suspending nodes inside a subgraph are NOT supported: a child outcome
 *     with `suspend` fails the iteration (and thus every enclosing
 *     container) with a clear message — a parked job could not restore
 *     child-scope state.
 *   - Failures propagate level by level: a failed body node fails its
 *     iteration, which fails its container, which fails the enclosing
 *     iteration, and so on up to the top-level container — the message
 *     names the innermost node and its iteration path (SubgraphFailedError).
 *     Every recorded child run of a compensable type carries its
 *     compensation snapshot, so the engine's compensation sweep (and the
 *     leftovers of a job ending without one) walks the flat trace and
 *     covers creates at any depth.
 *   - Child-scope state is never persisted: a crash mid-loop re-executes the
 *     whole OUTERMOST container on resume (its runs are persisted only when
 *     it completes) — best effort, consistent with the compensation model.
 *     Body nodes must tolerate the re-run (app nodes get stable idempotency
 *     keys per iteration path; creates are not deduplicated). Effects of an
 *     unfinished outermost container are therefore not among the leftovers
 *     of a job that crashes (JobStore.failPreservingProgress).
 *   - shouldAbort is polled between iterations (start of each runIteration)
 *     at every level; a requested cancellation raises
 *     SubgraphCancelledError, which the engine routes into the cancelled
 *     finish — the child runs recorded so far (all levels) join the trace
 *     first, so their effects become the job's leftovers.
 *   - The job deadline is checked between iterations too, at every level — a
 *     timed-out job must fail its container instead of looping past the
 *     timeout window.
 */
export class SubgraphRunner implements ISubgraphRunner {

    private readonly _args: ISubgraphRunnerArgs;

    /** Iteration path of the scope this runner's container runs in — empty
     *  for a top-level container. */
    private readonly _parentPath: ReadonlyArray<IWorkflowIterationStep>;

    /** Per-container graph derivations, memoized across iterations and
     *  shared with the nested runners (container ids are workflow-unique). */
    private readonly _subgraphs: Map<string, ISubgraph>;

    constructor(
        args: ISubgraphRunnerArgs,
        parentPath: ReadonlyArray<IWorkflowIterationStep> = [],
        subgraphs: Map<string, ISubgraph> = new Map(),
    ) {
        this._args = args;
        this._parentPath = parentPath;
        this._subgraphs = subgraphs;
    }

    public async runIteration({ containerId, iteration, context }: {
        containerId: string;
        iteration: number;
        context: JobContext;
    }): Promise<void> {
        const path: IWorkflowIterationStep[] = [...this._parentPath, { containerId, iteration }];
        if (path.length > WORKFLOW_MAX_CONTAINER_DEPTH) {
            throw new SubgraphFailedError(`Container "${containerId}" is nested ${path.length} levels deep `
                + `(${path.map(step => step.containerId).join(" > ")}) — loop containers can be nested at most `
                + `${WORKFLOW_MAX_CONTAINER_DEPTH} levels`);
        }
        if (await this._args.shouldAbort()) { throw new SubgraphCancelledError(); }
        const where = formatWorkflowIterationPath(path);
        if (this._args.deadline !== undefined && Date.now() > this._args.deadline) {
            throw new SubgraphFailedError(`Job timed out — loop container aborted between iterations (before ${where})`);
        }
        // Counted before the body so a pass that executes no node (e.g. a
        // collect-only map) is bounded too.
        this._args.budget.consumeIteration();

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
                    throw new SubgraphFailedError(`Subgraph nodes can never become ready in iteration ${where} `
                        + `(cycle or unsatisfiable join): ${stuck.join(", ")}`);
                }
                return;
            }

            this._args.budget.consumeExecution();
            const { run, error } = await this._executeChildNode(next, context, nodeRuns, path);
            nodeRuns.push(run);
            // A nested container aborted by a cancellation request: recorded
            // as cancelled (not failed) at every level, then passed on.
            const cancelled = error instanceof SubgraphCancelledError;
            if (cancelled) {
                run.status = "cancelled";
                delete run.error;
            }
            this._args.recordRun({
                ...run,
                containerId,
                iteration,
                iterationPath: path.map(step => ({ ...step })),
            });

            if (cancelled) { throw error; }
            if (run.status === "suspended") {
                throw new SubgraphFailedError(`Node "${next.id}" tried to suspend in iteration ${where} — `
                    + "suspending nodes inside loop containers are not supported");
            }
            if (run.status === "failed") {
                // A nested container's failure already names its innermost
                // cause and path — pass it on instead of wrapping it again.
                if (error instanceof SubgraphFailedError) { throw error; }
                throw new SubgraphFailedError(`Node "${next.id}" failed in iteration ${where}: ${run.error}`);
            }
        }
    }

    /** Derive (once per container) the subgraph the scheduler runs: the
     *  children, their sibling edges, and the seeded virtual start node
     *  whose outgoing edges point at the roots. */
    private _subgraph(containerId: string): ISubgraph {
        const memoized = this._subgraphs.get(containerId);
        if (memoized) { return memoized; }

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
     *  publications go to the child context, the iteration path travels
     *  along, and a child container runs its own iterations through a nested
     *  runner one level deeper. */
    private async _executeChildNode(
        node: IWorkflowNode,
        context: JobContext,
        nodeRuns: INodeRun[],
        path: ReadonlyArray<IWorkflowIterationStep>,
    ): Promise<{ run: INodeRun; error?: unknown }> {
        const { run, error } = await executeNodeOnce({
            workflow: this._args.workflow,
            node, context,
            user: this._args.user,
            jobId: this._args.jobId,
            debug: this._args.debug,
            trace: this._args.trace,
            attempt: nodeRuns.filter(r => r.nodeId === node.id).length + 1,
            subgraph: new SubgraphRunner(this._args, path, this._subgraphs),
            iterationPath: path,
            resuming: false,
            resumePayload: undefined,
        });
        // Log the originating failure once — a nested container's failure
        // was logged where it happened (or is the engine's to log).
        if (error !== undefined && !(error instanceof SubgraphCancelledError) && !(error instanceof SubgraphFailedError)) {
            consoleError(`Workflow job ${this._args.jobId}: subgraph node "${node.id}" failed in iteration `
                + formatWorkflowIterationPath(path), error);
        }
        return { run, error };
    }
}
