import type { IWorkflowEdge, IWorkflowNode } from "herp-types";
import type { IJobContext, INodeRun, IWaitState, IWorkflowJobRecord, JobLogLevel, JobStatus } from "./types.js";
import type User from "../../user/User.js";
import type Workflow from "../Workflow.js";
import { JobContext } from "./JobContext.js";
import { SubgraphCancelledError, SubgraphRunner } from "./SubgraphRunner.js";
import { executeNodeOnce } from "./nodeExecution.js";
import { nextReadyNode, stuckNodes } from "./scheduler.js";
import JobStore from "./JobStore.js";
import JobDocumentService from "./JobDocumentService.js";
import NodeTypeService from "./NodeTypeService.js";
import WorkflowSchema from "../WorkflowSchema.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import UserService from "../../user/UserService.js";
import { consoleError } from "../../utils/helper.js";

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
 * Container nodes (loops): nodes with `parent` set — and every edge touching
 * them — belong to their container's subgraph and are INVISIBLE to this main
 * scheduler; the container node runs them through the SubgraphRunner. Their
 * trace entries carry the real child node id plus structured
 * `containerId`/`iteration` fields; the scheduler ignores every run with a
 * containerId.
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
            // no compensation sweep (plan decision: compensate only failures
            // of actual execution).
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
        const { password: _password, ...safeUserValues } = user.cloneValues() as Record<string, unknown>;
        context.attachExecutionUser(safeUserValues);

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

        for (;;) {
            if (deadline && Date.now() > deadline) {
                await this._finishFailed({
                    job, instanceId, workflow, context, nodeRuns, user,
                    error: `Job timed out after ${job.timeoutSeconds}s`,
                });
                return;
            }
            if (await store.isCancellationRequested(job._id)) {
                await this._finishTerminal({ job, instanceId, status: "cancelled", context, nodeRuns });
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

            const { run, childRuns, suspendState, terminate, cancelled } = await this._executeNode(job, workflow, nextNode, context, user, deadline);
            nodeRuns.push(...childRuns, run);

            if (cancelled) {
                // A loop container aborted because cancellation was requested
                // mid-loop: the job ends cancelled, never failed.
                await this._finishTerminal({ job, instanceId, status: "cancelled", context, nodeRuns });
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
                // Phase 4 wires the wake-ups; the engine already parks cleanly.
                const waitState: IWaitState = { reason: "callback", ...suspendState, nodeId: nextNode.id };
                const parked = await store.suspend(job._id, instanceId, {
                    context: context.data, nodeRuns, waitState,
                });
                if (!parked) {
                    // Either cancellation was requested while the node ran
                    // (suspend refuses atomically) or the claim was lost.
                    if (await store.isCancellationRequested(job._id)) {
                        await this._finishTerminal({ job, instanceId, status: "cancelled", context, nodeRuns });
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
                // external cancellation).
                await this._finishTerminal({ job, instanceId, status: terminate, context, nodeRuns });
                return;
            }

            const owned = await store.saveProgress(job._id, instanceId, { context: context.data, nodeRuns });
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
        if (!JobDocumentService.getInstance().isObserved(job._id)) return;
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
     *  another runner still drives the job and may keep its tasks). */
    private async _finishTerminal(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        status: Extract<JobStatus, "done" | "failed" | "cancelled" | "compensated">;
        context: JobContext;
        nodeRuns: INodeRun[];
        error?: string;
    }): Promise<void> {
        const finished = await JobStore.getInstance().finish(args.job._id, args.instanceId, args.status, {
            context: args.context.data, nodeRuns: args.nodeRuns, error: args.error,
        });
        if (!finished) return;
        await this._cancelOpenUserTasks(args.job._id);
        this._publishLive(args.job, {
            status: args.status,
            context: args.context.data,
            nodeRuns: args.nodeRuns,
            error: args.error,
            endedAt: new Date(),
        });
    }

    /**
     * Terminal failure with a best-effort compensation sweep (plan decision:
     * failed → compensated, no ACID): walk the DONE runs in reverse execution
     * order — loop child runs included — and call compensate() on every
     * compensable node type. Each attempt is logged onto its nodeRun
     * ("compensated" / "compensation failed: …"). At least one success
     * finishes the job as `compensated`, otherwise `failed`; the error stays
     * either way. Applies to node failures, timeouts and deadlocks — never to
     * cancellations or pre-execution identity failures.
     *
     * The sweep is fenced: beginCompensation transitions running →
     * compensating atomically on the claim, so a stale runner (job reclaimed
     * meanwhile) never deletes records of a job another runner legitimately
     * re-executes.
     */
    private async _finishFailed(args: {
        job: IWorkflowJobRecord;
        instanceId: string;
        workflow: Workflow;
        context: JobContext;
        nodeRuns: INodeRun[];
        user: User;
        error: string;
    }): Promise<void> {
        const store = JobStore.getInstance();
        let compensatedAny = false;
        if (await store.beginCompensation(args.job._id, args.instanceId)) {
            compensatedAny = await this._compensate(args);
        }
        const status = compensatedAny ? "compensated" as const : "failed" as const;
        await this._finishTerminal({
            job: args.job, instanceId: args.instanceId, status,
            context: args.context, nodeRuns: args.nodeRuns, error: args.error,
        });
    }

    /** The compensation sweep itself: reverse order (undo later effects
     *  first) over ALL done runs — top-level and loop children alike (child
     *  runs carry their real node id; their outputs are snapshotted on the
     *  run because the child scope is discarded after the loop). */
    private async _compensate(args: {
        job: IWorkflowJobRecord;
        workflow: Workflow;
        context: JobContext;
        nodeRuns: INodeRun[];
        user: User;
    }): Promise<boolean> {
        const nodesById = new Map(args.workflow.nodes.map(n => [n.id, n]));
        let compensatedAny = false;
        for (let index = args.nodeRuns.length - 1; index >= 0; index--) {
            const run = args.nodeRuns[index];
            if (run.status !== "done") continue;
            const node = nodesById.get(run.nodeId);
            if (!node) continue;
            const nodeType = NodeTypeService.getInstance().getNodeType(run.nodeType);
            if (!nodeType?.compensable) continue;
            const log = (level: JobLogLevel, message: string) => {
                run.logs.push({ level, message, at: new Date() });
            };
            try {
                await nodeType.compensate({
                    workflow: args.workflow, node,
                    config: (node.config ?? {}) as Record<string, unknown>,
                    // Compensable runs always snapshot their outputs; the
                    // context fallback covers legacy runs persisted before.
                    outputs: run.outputs ?? args.context.data.nodes[run.nodeId] ?? {},
                    context: args.context,
                    user: args.user,
                    jobId: args.job._id,
                    log,
                });
                log("info", "compensated");
                compensatedAny = true;
            } catch (e) {
                log("error", `compensation failed: ${(e as Error).message}`);
                consoleError(`Workflow job ${args.job._id}: compensation of node "${run.nodeId}" failed`, e);
            }
        }
        return compensatedAny;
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
    ): Promise<{ run: INodeRun; childRuns: INodeRun[]; suspendState?: Omit<IWaitState, "nodeId">; terminate?: "done" | "cancelled"; cancelled?: boolean }> {
        // Top-level attempts count containerId-free runs only — loop child
        // runs carry the real child id and must never inflate a top-level
        // node's attempt counter.
        const previousRuns = job.nodeRuns.filter(r => r.nodeId === node.id && r.containerId === undefined);

        // Child runs of loop containers land in the trace BEFORE the
        // container's own run (execution order), tagged by the runner with
        // containerId/iteration.
        const childRuns: INodeRun[] = [];
        const subgraph = new SubgraphRunner({
            workflow, user, deadline,
            jobId: job._id,
            debug: job.debug,
            recordRun: childRun => childRuns.push(childRun),
            shouldAbort: () => JobStore.getInstance().isCancellationRequested(job._id),
        });

        const { run, suspendState, terminate, error } = await executeNodeOnce({
            workflow, node, context, user,
            jobId: job._id,
            debug: job.debug,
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
        if (!hid) throw new Error("Job has neither runAs nor a triggering user");
        return UserService.getInstance().getUserById(hid);
    }
}

export default Engine;
