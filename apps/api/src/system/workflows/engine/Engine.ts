import type { IWorkflowEdge, IWorkflowJobLeftovers, IWorkflowNode } from "herp-types";
import type { IJobContext, INodeRun, IWaitState, IWorkflowJobRecord, JobLogLevel, JobStatus } from "./types.js";
import type User from "../../user/User.js";
import type Workflow from "../Workflow.js";
import { JobContext } from "./JobContext.js";
import { LoopExecutionBudget, SubgraphCancelledError, SubgraphRunner } from "./SubgraphRunner.js";
import { executeNodeOnce } from "./nodeExecution.js";
import { nextReadyNode, stuckNodes } from "./scheduler.js";
import { TraceSnapshotBudget, compactJobState, describePersistError } from "./jobStateSize.js";
import { awaitsUndo, jobLeftovers, logLeftovers } from "./jobLeftovers.js";
import JobStore from "./JobStore.js";
import JobDocumentService from "./JobDocumentService.js";
import NodeTypeService from "./NodeTypeService.js";
import WorkflowSchema from "../WorkflowSchema.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import UserService from "../../user/UserService.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import { consoleError } from "../../utils/helper.js";
import { stripSensitive } from "../../utils/sensitiveValues.js";

/**
 * @file The workflow engine: executes one claimed job over its workflow snapshot — main-graph
 * scheduling, loop containers through the (nested) subgraph runners with one per-job loop budget
 * of body executions and iterations and one trace budget for every level, per-node progress
 * persistence after every top-level node, suspend, terminal finish and the compensation sweep
 * over the flat trace of all loop levels — and ends the job consistently when its state cannot
 * be stored. A sweep that cannot undo everything flags the job (compensationIncomplete) and
 * reports it to the system log; so does a cancellation after compensable runs took effect, at
 * any loop depth (it runs no undo, the effects stay as the job's leftovers).
 */

type TerminalStatus = Extract<JobStatus, "done" | "failed" | "cancelled" | "compensated">;

/** Outcome of a compensation sweep: anything undone, and every undo that failed. */
interface ICompensationSweep {
    compensatedAny: boolean;
    failures: string[];
}

/**
 * Executes one claimed job: walks the control-flow graph of the job's
 * workflow snapshot. A node is ready when every incoming edge is satisfied
 * (source node done AND the source released that edge's branch). Data never
 * travels on edges — nodes read the job context via expressions, outputs are
 * published to `nodes.<id>`.
 *
 * Progress (context + nodeRuns) is persisted after every node, so a crashed
 * runner's job resumes where it stopped: completed nodes are never
 * re-executed (their outputs are already in the context).
 *
 * A write of the job state that fails (the document outgrew MongoDB's 16 MB
 * limit, or any other write error) ends the job like a node failure:
 * compensation of everything done, then a failed terminal status with the
 * reason and a system log entry. A job left `running` would be reclaimed and
 * re-run its nodes; a job ended without compensation would leave its records
 * while the once-guard lets a retry create them again. Size limits:
 * jobStateSize.ts.
 *
 * Container nodes (loops): nodes with `parent` set — and every edge touching
 * them — belong to their container's subgraph and are INVISIBLE to this main
 * scheduler; the container node runs them through the SubgraphRunner (nested
 * containers through nested runners). Their trace entries carry the real
 * child node id plus structured `containerId`/`iteration`/`iterationPath`
 * fields; the scheduler ignores every run with a containerId. Progress is
 * persisted per TOP-LEVEL node only: a crash inside a loop re-runs the
 * outermost container on the next claim.
 */
class Engine {
    private static instance: Engine;

    public static getInstance(): Engine {
        if (!Engine.instance) {
            Engine.instance = new Engine();
        }
        return Engine.instance;
    }

    private constructor() {}

    public async executeJob(job: IWorkflowJobRecord, instanceId: string): Promise<void> {
        const store = JobStore.getInstance();
        const context = new JobContext(job.context);
        const nodeRuns: INodeRun[] = [...job.nodeRuns];

        let user: User;
        try {
            user = await this._resolveUser(job);
        } catch (e) {
            // Pre-execution identity failure: no node ran with this claim, so
            // there is no compensation sweep. Only failures of real execution
            // are compensated.
            await this._finishTerminal({
                job, instanceId, status: "failed", context, nodeRuns,
                error: `Execution identity could not be resolved: ${(e as Error).message}`,
            });
            return;
        }
        // Expose the execution identity to expressions and condition
        // snapshots ({{context(currentUser:…)}} / conditions on
        // `currentUser.…`) — same values the scheduled-query trigger exposes.
        // Credentials never enter the context: an inspected condition key
        // would persist its value into the job record.
        context.attachExecutionUser(stripSensitive(user.schema, user.cloneValues()) as Record<string, unknown>);

        // Rebuild the workflow from the snapshot (never from the live config).
        const workflow = new WorkflowSchema().build(job.workflowSnapshot);
        // Container children and every edge touching them are internal to
        // their container's subgraph — the main scheduler never sees them.
        // Decorative nodes (comment boxes) are pure canvas annotations: an
        // unfiltered comment would count as "ready" (no incoming edges) and
        // get executed.
        const childIds = new Set(workflow.nodes.filter(n => !!n.parent).map(n => n.id));
        const topNodes = workflow.nodes.filter(n => !childIds.has(n.id)
            && !NodeTypeService.getInstance().isDecorative(n.nodeType));
        const nodes = new Map<string, IWorkflowNode>(topNodes.map(n => [n.id, n]));
        const edges: IWorkflowEdge[] = workflow.edges.filter(e => !childIds.has(e.from) && !childIds.has(e.to));

        const deadline = job.timeoutSeconds && job.startedAt
            ? job.startedAt.getTime() + job.timeoutSeconds * 1000
            : undefined;
        // One trace budget per job, continued from the persisted runs —
        // loop child runs of every level included.
        const trace = TraceSnapshotBudget.forRuns(nodeRuns);
        // One loop budget (body executions + iterations) for every container
        // of this job, all levels — executions seeded with the child runs
        // earlier claims already persisted.
        const budget = new LoopExecutionBudget(nodeRuns.filter(r => r.containerId !== undefined).length);

        for (;;) {
            if (deadline && Date.now() > deadline) {
                await this._finishFailed({
                    job, instanceId, workflow, context, nodeRuns, user,
                    error: `Job timed out after ${job.timeoutSeconds}s`,
                });
                return;
            }
            if (await store.isCancellationRequested(job._id)) {
                await this._finishCancelled({ job, instanceId, context, nodeRuns });
                return;
            }

            const nextNode = nextReadyNode(topNodes, edges, nodeRuns, nodes);
            if (!nextNode) {
                // Nothing ready: either the flow completed, or nodes are stuck
                // in a cycle / mutual wait — that is a broken graph and must
                // fail loudly, never report a silent "done".
                const stuck = stuckNodes(topNodes, edges, nodeRuns, nodes);
                if (stuck.length > 0) {
                    await this._finishFailed({
                        job, instanceId, workflow, context, nodeRuns, user,
                        error: `Nodes can never become ready (cycle or unsatisfiable join): ${stuck.join(", ")}`,
                    });
                    return;
                }
                await this._finishTerminal({ job, instanceId, status: "done", context, nodeRuns });
                return;
            }

            const { run, childRuns, suspendState, terminate, cancelled } = await this._executeNode(job, workflow, nextNode, context, user, deadline, trace, budget);
            nodeRuns.push(...childRuns, run);

            if (cancelled) {
                // A loop container aborted because cancellation was requested
                // mid-loop: the job ends cancelled, never failed.
                await this._finishCancelled({ job, instanceId, context, nodeRuns });
                return;
            }
            if (run.status === "failed") {
                await this._finishFailed({
                    job, instanceId, workflow, context, nodeRuns, user,
                    error: `Node "${nextNode.id}" failed: ${run.error}`,
                });
                return;
            }
            if (run.status === "suspended") {
                // The job parks here. A user task, a delay or a resume call wakes it later.
                const waitState: IWaitState = { reason: "callback", ...suspendState, nodeId: nextNode.id };
                let parked: boolean;
                try {
                    parked = await store.suspend(job._id, instanceId, {
                        context: context.data, nodeRuns, waitState,
                    });
                } catch (e) {
                    await this._failOnPersistError({ job, instanceId, workflow, context, nodeRuns, user, nodeId: nextNode.id, error: e });
                    return;
                }
                if (!parked) {
                    // Either cancellation was requested while the node ran
                    // (suspend refuses atomically) or the claim was lost.
                    if (await store.isCancellationRequested(job._id)) {
                        await this._finishCancelled({ job, instanceId, context, nodeRuns });
                    }
                    return;
                }
                // The projection strips the waitState token before publishing.
                this._publishLive(job, { status: "suspended", context: context.data, nodeRuns, waitState });
                return;
            }
            if (terminate) {
                // End node: the job finishes NOW with the configured status —
                // the shared terminal path also closes open user tasks.
                // Cancelled terminations never compensate (same rule as
                // external cancellation) and keep their leftovers like it.
                if (terminate === "cancelled") { await this._finishCancelled({ job, instanceId, context, nodeRuns }); } else { await this._finishTerminal({ job, instanceId, status: terminate, context, nodeRuns }); }
                return;
            }

            let owned: boolean;
            try {
                owned = await store.saveProgress(job._id, instanceId, { context: context.data, nodeRuns });
            } catch (e) {
                await this._failOnPersistError({ job, instanceId, workflow, context, nodeRuns, user, nodeId: nextNode.id, error: e });
                return;
            }
            if (!owned) {
                // Claim lost (reclaimed as stale while a node ran long) —
                // another runner owns the job now; abort without writing.
                consoleError(`Workflow job ${job._id}: claim lost after node "${nextNode.id}", aborting this execution`);
                return;
            }
            this._publishLive(job, { status: "running", context: context.data, nodeRuns });
        }
    }

    /**
     * Live-view side channel: mirror an already-persisted job state change
     * into the SharedDocument projection. A pure no-op unless the job is
     * being observed; guarded so the live view can never affect execution.
     */
    private _publishLive(job: IWorkflowJobRecord, changes: Partial<IWorkflowJobRecord>): void {
        // Guard first: without an observer even cloning the runs is wasted work.
        if (!JobDocumentService.getInstance().isObserved(job._id)) { return; }
        try {
            JobDocumentService.getInstance().publish({ ...job, ...changes, nodeRuns: [...(changes.nodeRuns ?? job.nodeRuns)], updatedAt: new Date() });
        } catch (e) {
            consoleError(`Workflow job ${job._id}: publishing the live document failed`, e);
        }
    }

    /** Terminal finish shared by every exit path: persist the status (fenced
     *  by the claim), cancel still-open user tasks and mirror the state into
     *  the live document. The task sweep also runs on "done" — the generic
     *  token resume can complete a job while its task record is still open.
     *  Both cascades only when finish() owned the claim (a lost claim means
     *  another runner still drives the job and may keep its tasks). Returns
     *  whether this runner finished the job. */
    private async _finishTerminal(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        status: TerminalStatus;
        context: JobContext;
        nodeRuns: INodeRun[];
        error?: string;
        compensationIncomplete?: boolean;
        leftovers?: IWorkflowJobLeftovers;
    }): Promise<boolean> {
        const stored = await this._storeTerminal(args);
        if (!stored.finished) { return false; }
        await this._cancelOpenUserTasks(args.job._id);
        this._publishLive(args.job, {
            status: args.status,
            context: stored.context,
            nodeRuns: stored.nodeRuns,
            error: args.error,
            ...(args.compensationIncomplete ? { compensationIncomplete: true } : {}),
            ...(args.leftovers ? { leftovers: args.leftovers } : {}),
            endedAt: new Date(),
        });
        return true;
    }

    /**
     * Terminal cancel (requested cancellation, a loop aborted by it, an End
     * node ending `cancelled`): never compensates. Runs that took effect stay
     * as the job's leftovers — flagged compensationIncomplete like a failed
     * undo, so the job blocks its once-per-record trigger until an admin
     * resolves it (a retry would create the records again), and reported to
     * the system log. A cancel without effects ends plain cancelled.
     */
    private async _finishCancelled(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        context: JobContext;
        nodeRuns: INodeRun[];
    }): Promise<void> {
        const leftovers = jobLeftovers("cancelled", args.nodeRuns, args.context.data);
        const finished = await this._finishTerminal({
            ...args, status: "cancelled",
            ...(leftovers ? { compensationIncomplete: true, leftovers } : {}),
        });
        if (finished && leftovers) { logLeftovers({ _id: args.job._id, workflowName: args.job.workflowName, context: args.context.data }, leftovers); }
    }

    /**
     * The terminal write, degrading instead of leaving the job `running`:
     * the full state first; when that cannot be stored, a compacted state
     * (snapshots and large context values trimmed — a finished job is never
     * resumed, see compactJobState); last the status alone over the last
     * persisted progress. Throws only when even that write fails (the
     * runner's crash path takes over). Returns what was stored. The
     * compensationIncomplete flag and the leftovers land with every variant.
     */
    private async _storeTerminal(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        status: TerminalStatus;
        context: JobContext;
        nodeRuns: INodeRun[];
        error?: string;
        compensationIncomplete?: boolean;
        leftovers?: IWorkflowJobLeftovers;
    }): Promise<{ finished: boolean; context: IJobContext; nodeRuns: INodeRun[] }> {
        const store = JobStore.getInstance();
        const { job, instanceId, status, error, compensationIncomplete, leftovers } = args;
        let fullError: unknown;
        try {
            const finished = await store.finish(job._id, instanceId, status, { context: args.context.data, nodeRuns: args.nodeRuns, error, compensationIncomplete, leftovers });
            return { finished, context: args.context.data, nodeRuns: args.nodeRuns };
        } catch (e) {
            fullError = e;
        }
        const reason = describePersistError(fullError, args.context.data, args.nodeRuns);
        const compacted = compactJobState(args.context.data, args.nodeRuns,
            `The trace of this job was trimmed: its full state could not be stored (${reason})`);
        // A write that matched nothing (claim lost) ended nothing: no "ended" entry then — the
        // runner that owns the job now reports its end.
        try {
            const finished = await store.finish(job._id, instanceId, status, { context: compacted.context, nodeRuns: compacted.nodeRuns, error, compensationIncomplete, leftovers });
            if (finished) { this._logSystem(job, "warning", `ended ${status} with a trimmed trace — its full state could not be stored`, reason); }
            return { finished, ...compacted };
        } catch (e) {
            const finished = await store.finishPreservingProgress(job._id, instanceId, status, error, compensationIncomplete === true, leftovers);
            if (finished) {
                this._logSystem(job, "error", `ended ${status} keeping its last stored progress — not even a trimmed state could be stored`,
                    `${reason}\ntrimmed state: ${describePersistError(e, compacted.context, compacted.nodeRuns)}`);
            }
            return { finished, ...compacted };
        }
    }

    /** A failed job-state write mid-run: the job ends like on a node failure
     *  (compensation of every done run — the in-memory trace holds them all,
     *  including those the failed write was about to store), with the reason
     *  as the job error and a system log entry naming the largest parts. */
    private async _failOnPersistError(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        workflow: Workflow;
        context: JobContext;
        nodeRuns: INodeRun[];
        user: User;
        nodeId: string;
        error: unknown;
    }): Promise<void> {
        const reason = describePersistError(args.error, args.context.data, args.nodeRuns);
        const error = `Storing the job state after node "${args.nodeId}" failed: ${reason}`;
        consoleError(`Workflow job ${args.job._id}: ${error}`, args.error);
        const status = await this._finishFailed({ ...args, error });
        this._logSystem(args.job, "error", status
            ? `could not store its state after node "${args.nodeId}" and ended ${status}`
            : `could not store its state after node "${args.nodeId}"; its claim was lost meanwhile, another runner continues it`, error);
    }

    /** Job diagnostics (storage, incomplete compensation) go to the system
     *  log (never notifications). */
    private _logSystem(job: IWorkflowJobRecord, variant: "warning" | "error", message: string, details: string): void {
        try {
            SystemLogMessageService.getInstance().log({
                message: `Workflow "${job.workflowName}": job ${job._id} ${message}`,
                variant,
                source: "server",
                details: `workflow ${job.workflowName} (job ${job._id}): ${details}`,
            });
        } catch (e) {
            consoleError(`Workflow job ${job._id}: writing the system log failed`, e);
        }
    }

    /**
     * Terminal failure with a best-effort compensation sweep. There is no
     * transaction, so a failed job is undone node by node and can end as
     * `compensated`. The sweep walks the DONE runs (and failed runs carrying
     * their compensation snapshot) in reverse execution order — loop child
     * runs included — and calls compensate() on every compensable node type.
     * Each attempt is logged onto its nodeRun
     * ("compensated" / "compensation failed: …"). At least one success
     * finishes the job as `compensated`, otherwise `failed`; the error stays
     * either way. Applies to node failures, timeouts and deadlocks — never to
     * cancellations or pre-execution identity failures. Any failed undo
     * flags the job compensationIncomplete (it blocks its once-per-record
     * trigger until an admin resolves it) with a system log entry.
     *
     * The sweep is fenced: beginCompensation transitions running →
     * compensating atomically on the claim, so a stale runner (job reclaimed
     * meanwhile) never deletes records of a job another runner legitimately
     * re-executes. Returns the final status, or undefined when the claim was
     * lost (another runner owns the job).
     */
    private async _finishFailed(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        workflow: Workflow;
        context: JobContext;
        nodeRuns: INodeRun[];
        user: User;
        error: string;
    }): Promise<"compensated" | "failed" | undefined> {
        const store = JobStore.getInstance();
        let sweep: ICompensationSweep = { compensatedAny: false, failures: [] };
        if (await store.beginCompensation(args.job._id, args.instanceId)) {
            sweep = await this._compensate(args);
        }
        const status = sweep.compensatedAny ? "compensated" as const : "failed" as const;
        const compensationIncomplete = sweep.failures.length > 0;
        const finished = await this._finishTerminal({
            job: args.job, instanceId: args.instanceId, status,
            context: args.context, nodeRuns: args.nodeRuns, error: args.error,
            compensationIncomplete,
        });
        if (finished && compensationIncomplete) {
            const contentId = args.context.data.trigger.contentId;
            this._logSystem(args.job, "error",
                `ended ${status} but could not undo everything — records it created may still exist`,
                `an administrator must check them and resolve the job in the workflow's runs`
                + (typeof contentId === "string" && contentId ? `; until then its once-per-record trigger stays blocked for ${contentId}` : "")
                + `\n${sweep.failures.join("\n")}`);
        }
        return finished ? status : undefined;
    }

    /** The compensation sweep itself: reverse order (undo later effects
     *  first) over ALL done runs — top-level and loop children of every
     *  nesting level alike (child runs carry their real node id; their undo
     *  data lives on the run's compensation snapshot because the child scope
     *  is discarded after the loop) — plus every failed run that carries its
     *  compensation snapshot (its effect happened before a later step of the
     *  run failed). Returns whether anything was undone and every undo that
     *  failed. */
    private async _compensate(args: {
        job: IWorkflowJobRecord;
        workflow: Workflow;
        context: JobContext;
        nodeRuns: INodeRun[];
        user: User;
    }): Promise<ICompensationSweep> {
        const nodesById = new Map(args.workflow.nodes.map(n => [n.id, n]));
        const sweep: ICompensationSweep = { compensatedAny: false, failures: [] };
        for (let index = args.nodeRuns.length - 1; index >= 0; index--) {
            const run = args.nodeRuns[index];
            // Same selection as the leftovers of a job ending without an undo (jobLeftovers.ts).
            const nodeType = NodeTypeService.getInstance().getNodeType(run.nodeType);
            if (!awaitsUndo(run, nodeType)) { continue; }
            const node = nodesById.get(run.nodeId);
            if (!node) { continue; }
            const log = (level: JobLogLevel, message: string) => {
                run.logs.push({ level, message, at: new Date() });
            };
            if (!nodeType) {
                // Undo data without a node type to apply it (e.g. its app was removed).
                const message = `node type "${run.nodeType}" is not registered`;
                log("error", `compensation failed: ${message}`);
                sweep.failures.push(`node "${run.nodeId}": ${message}`);
                continue;
            }
            try {
                await nodeType.compensate({
                    workflow: args.workflow, node,
                    config: (node.config ?? {}) as Record<string, unknown>,
                    // Compensable runs always carry their compensation
                    // snapshot; the fallbacks cover runs persisted before
                    // (outputs snapshot, then the published context).
                    outputs: run.compensation ?? run.outputs ?? args.context.data.nodes[run.nodeId] ?? {},
                    context: args.context,
                    user: args.user,
                    jobId: args.job._id,
                    log,
                });
                log("info", "compensated");
                sweep.compensatedAny = true;
            } catch (e) {
                log("error", `compensation failed: ${(e as Error).message}`);
                sweep.failures.push(`node "${run.nodeId}": ${(e as Error).message}`);
                consoleError(`Workflow job ${args.job._id}: compensation of node "${run.nodeId}" failed`, e);
            }
        }
        return sweep;
    }

    /** Best-effort cascade after a terminal finish: the job will never
     *  consume a submission again, so its still-open user tasks are
     *  cancelled (idempotent — only open tasks are touched). */
    private async _cancelOpenUserTasks(jobId: string): Promise<void> {
        try {
            await WorkflowTaskService.getInstance().cancelForJob(jobId);
        } catch (e) {
            consoleError(`Workflow job ${jobId}: cancelling open user tasks failed`, e);
        }
    }

    private async _executeNode(
        job: IWorkflowJobRecord,
        workflow: Workflow,
        node: IWorkflowNode,
        context: JobContext,
        user: User,
        deadline: number | undefined,
        trace: TraceSnapshotBudget,
        budget: LoopExecutionBudget,
    ): Promise<{ run: INodeRun; childRuns: INodeRun[]; suspendState?: Omit<IWaitState, "nodeId">; terminate?: "done" | "cancelled"; cancelled?: boolean }> {
        // Top-level attempts count containerId-free runs only — loop child
        // runs carry the real child id and must never inflate a top-level
        // node's attempt counter.
        const previousRuns = job.nodeRuns.filter(r => r.nodeId === node.id && r.containerId === undefined);

        // Child runs of loop containers (all nesting levels, flat) land in
        // the trace BEFORE the container's own run (execution order), tagged
        // by the runners with containerId/iteration/iterationPath.
        const childRuns: INodeRun[] = [];
        const subgraph = new SubgraphRunner({
            workflow, user, deadline, budget,
            jobId: job._id,
            debug: job.debug,
            trace,
            recordRun: childRun => childRuns.push(childRun),
            shouldAbort: () => JobStore.getInstance().isCancellationRequested(job._id),
        });

        const { run, suspendState, terminate, error } = await executeNodeOnce({
            workflow, node, context, user,
            jobId: job._id,
            debug: job.debug,
            trace,
            attempt: previousRuns.length + 1,
            subgraph,
            resuming: previousRuns.at(-1)?.status === "suspended",
            resumePayload: job.resume?.nodeId === node.id ? job.resume.payload : undefined,
        });

        let cancelled = false;
        if (error instanceof SubgraphCancelledError) {
            // Not a node bug: the job's cancellation was requested while the
            // container looped — route into the cancelled finish and record
            // the container run as cancelled, not failed.
            run.status = "cancelled";
            delete run.error;
            cancelled = true;
        } else if (error !== undefined) {
            consoleError(`Workflow job ${job._id}: node "${node.id}" failed`, error);
        }
        return { run, childRuns, suspendState, terminate, cancelled };
    }

    /** The job's execution identity: the workflow's runAs user, else the
     *  triggering user. Loaded fresh so role changes apply. */
    private async _resolveUser(job: IWorkflowJobRecord): Promise<User> {
        const hid = job.runAsHid ?? job.triggeredByHid;
        if (!hid) { throw new Error("Job has neither runAs nor a triggering user"); }
        return UserService.getInstance().getUserById(hid);
    }
}

export default Engine;
