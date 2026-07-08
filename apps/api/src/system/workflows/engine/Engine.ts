import type { IWorkflowEdge, IWorkflowNode } from "herp-types";
import type { INodeRun, IWaitState, IWorkflowJobRecord, JobLogLevel } from "./types.js";
import type User from "../../user/User.js";
import type Workflow from "../Workflow.js";
import { DEFAULT_BRANCH } from "./NodeType.js";
import { JobContext } from "./JobContext.js";
import JobStore from "./JobStore.js";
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
            if (await store.finish(job._id, instanceId, "failed", {
                context: context.data, nodeRuns,
                error: `Execution identity could not be resolved: ${(e as Error).message}`,
            })) await this._cancelOpenUserTasks(job._id);
            return;
        }

        // Rebuild the workflow from the snapshot (never from the live config).
        const workflow = new WorkflowSchema().build(job.workflowSnapshot);
        const nodes = new Map<string, IWorkflowNode>(workflow.nodes.map(n => [n.id, n]));
        const edges = workflow.edges;

        const deadline = job.timeoutSeconds && job.startedAt
            ? job.startedAt.getTime() + job.timeoutSeconds * 1000
            : undefined;

        for (;;) {
            if (deadline && Date.now() > deadline) {
                if (await store.finish(job._id, instanceId, "failed", {
                    context: context.data, nodeRuns,
                    error: `Job timed out after ${job.timeoutSeconds}s`,
                })) await this._cancelOpenUserTasks(job._id);
                return;
            }
            if (await store.isCancellationRequested(job._id)) {
                if (await store.finish(job._id, instanceId, "cancelled", { context: context.data, nodeRuns })) {
                    await this._cancelOpenUserTasks(job._id);
                }
                return;
            }

            const nextNode = this._nextReadyNode(workflow.nodes, edges, nodeRuns, nodes);
            if (!nextNode) {
                // Nothing ready: either the flow completed, or nodes are stuck
                // in a cycle / mutual wait — that is a broken graph and must
                // fail loudly, never report a silent "done".
                const stuck = this._stuckNodes(workflow.nodes, edges, nodeRuns, nodes);
                if (stuck.length > 0) {
                    if (await store.finish(job._id, instanceId, "failed", {
                        context: context.data, nodeRuns,
                        error: `Nodes can never become ready (cycle or unsatisfiable join): ${stuck.join(", ")}`,
                    })) await this._cancelOpenUserTasks(job._id);
                    return;
                }
                if (await store.finish(job._id, instanceId, "done", { context: context.data, nodeRuns })) {
                    // Sweep, not no-op: the generic token resume can complete
                    // a job while its task record is still open.
                    await this._cancelOpenUserTasks(job._id);
                }
                return;
            }

            const { run, suspendState } = await this._executeNode(job, workflow, nextNode, context, user);
            nodeRuns.push(run);

            if (run.status === "failed") {
                if (await store.finish(job._id, instanceId, "failed", {
                    context: context.data, nodeRuns,
                    error: `Node "${nextNode.id}" failed: ${run.error}`,
                })) await this._cancelOpenUserTasks(job._id);
                return;
            }
            if (run.status === "suspended") {
                // Phase 4 wires the wake-ups; the engine already parks cleanly.
                const parked = await store.suspend(job._id, instanceId, {
                    context: context.data, nodeRuns,
                    waitState: { reason: "callback", ...suspendState, nodeId: nextNode.id },
                });
                if (!parked) {
                    // Either cancellation was requested while the node ran
                    // (suspend refuses atomically) or the claim was lost.
                    if (await store.isCancellationRequested(job._id)) {
                        if (await store.finish(job._id, instanceId, "cancelled", { context: context.data, nodeRuns })) {
                            await this._cancelOpenUserTasks(job._id);
                        }
                    }
                    return;
                }
                return;
            }

            const owned = await store.saveProgress(job._id, instanceId, { context: context.data, nodeRuns });
            if (!owned) {
                // Claim lost (reclaimed as stale while a node ran long) —
                // another runner owns the job now; abort without writing.
                consoleError(`Workflow job ${job._id}: claim lost after node "${nextNode.id}", aborting this execution`);
                return;
            }
        }
    }

    /** Best-effort cascade after a terminal failed/cancelled finish: the job
     *  will never consume a submission again, so its still-open user tasks
     *  are cancelled. Not called on "done" — the Ask-user-input node closes
     *  its task before the job can complete, so no open task can remain.
     *  Called only when finish() owned the claim (a lost claim means another
     *  runner still drives the job and may legitimately keep its tasks). */
    private async _cancelOpenUserTasks(jobId: string): Promise<void> {
        try {
            await WorkflowTaskService.getInstance().cancelForJob(jobId);
        } catch (e) {
            consoleError(`Workflow job ${jobId}: cancelling open user tasks failed`, e);
        }
    }

    /** Nodes that are neither done nor provably unreachable — with no ready
     *  node left they sit in a cycle or behind an unsatisfiable join. */
    private _stuckNodes(
        allNodes: IWorkflowNode[],
        edges: IWorkflowEdge[],
        nodeRuns: INodeRun[],
        nodes: Map<string, IWorkflowNode>,
    ): string[] {
        const done = new Set(nodeRuns.filter(r => r.status === "done").map(r => r.nodeId));
        const unreachable = this._unreachableNodes(allNodes, edges, nodeRuns, nodes);
        return allNodes
            .filter(n => !done.has(n.id) && !unreachable.has(n.id)
                && !NodeTypeService.getInstance().isTrigger(n.nodeType))
            .map(n => n.id);
    }

    /** Fixpoint over unreachable nodes: a node is unreachable when it has no
     *  incoming edges or every incoming edge is dead (source done on another
     *  branch, or source itself unreachable). The FIRED trigger is protected
     *  by its seeded done-run; UNFIRED triggers of multi-trigger workflows
     *  have no incoming edges, become unreachable, and thus their outgoing
     *  edges are dead — joins fed by several triggers proceed correctly. */
    private _unreachableNodes(
        allNodes: IWorkflowNode[],
        edges: IWorkflowEdge[],
        nodeRuns: INodeRun[],
        nodes: Map<string, IWorkflowNode>,
    ): Set<string> {
        const done = new Map<string, INodeRun>();
        for (const run of nodeRuns) {
            if (run.status === "done") done.set(run.nodeId, run);
        }
        const unreachable = new Set<string>();
        const edgeDead = (edge: IWorkflowEdge): boolean => {
            if (unreachable.has(edge.from)) return true;
            const sourceRun = done.get(edge.from);
            if (!sourceRun) return false;
            return (edge.fromBranch ?? DEFAULT_BRANCH) !== (sourceRun.branch ?? DEFAULT_BRANCH);
        };
        for (let changed = true; changed;) {
            changed = false;
            for (const node of allNodes) {
                if (done.has(node.id) || unreachable.has(node.id)) continue;
                const incoming = edges.filter(e => e.to === node.id && nodes.has(e.from));
                if (incoming.length === 0 || incoming.every(edgeDead)) {
                    unreachable.add(node.id);
                    changed = true;
                }
            }
        }
        return unreachable;
    }

    /** The next executable node. An incoming edge is *satisfied* when its
     *  source is done and released the edge's branch; it is *dead* when its
     *  source is done with a different branch or the source itself became
     *  unreachable (computed transitively). A node is ready when at least
     *  one incoming edge is satisfied and none is still open — i.e. it waits
     *  for all still-possible sources and ignores dead ones. This makes
     *  branch merges (if/else diamond) join correctly. Document order breaks
     *  ties, keeping execution deterministic. */
    private _nextReadyNode(
        allNodes: IWorkflowNode[],
        edges: IWorkflowEdge[],
        nodeRuns: INodeRun[],
        nodes: Map<string, IWorkflowNode>,
    ): IWorkflowNode | undefined {
        const done = new Map<string, INodeRun>();
        for (const run of nodeRuns) {
            if (run.status === "done") done.set(run.nodeId, run);
        }
        const edgeSatisfied = (edge: IWorkflowEdge): boolean => {
            const sourceRun = done.get(edge.from);
            if (!sourceRun) return false;
            return (edge.fromBranch ?? DEFAULT_BRANCH) === (sourceRun.branch ?? DEFAULT_BRANCH);
        };
        const unreachable = this._unreachableNodes(allNodes, edges, nodeRuns, nodes);
        const edgeDead = (edge: IWorkflowEdge): boolean => {
            if (unreachable.has(edge.from)) return true;
            const sourceRun = done.get(edge.from);
            if (!sourceRun) return false;
            return (edge.fromBranch ?? DEFAULT_BRANCH) !== (sourceRun.branch ?? DEFAULT_BRANCH);
        };

        for (const node of allNodes) {
            if (done.has(node.id) || unreachable.has(node.id)) continue;
            if (NodeTypeService.getInstance().isTrigger(node.nodeType)) continue;
            const incoming = edges.filter(e => e.to === node.id && nodes.has(e.from));
            const open = incoming.some(e => !edgeSatisfied(e) && !edgeDead(e));
            if (!open && incoming.some(edgeSatisfied)) return node;
        }
        return undefined;
    }

    private async _executeNode(
        job: IWorkflowJobRecord,
        workflow: Workflow,
        node: IWorkflowNode,
        context: JobContext,
        user: User,
    ): Promise<{ run: INodeRun; suspendState?: Omit<IWaitState, "nodeId"> }> {
        const previousRuns = job.nodeRuns.filter(r => r.nodeId === node.id);
        const run: INodeRun = {
            nodeId: node.id,
            nodeType: node.nodeType,
            attempt: previousRuns.length + 1,
            status: "done",
            startedAt: new Date(),
            logs: [],
        };
        const log = (level: JobLogLevel, message: string) => {
            run.logs.push({ level, message, at: new Date() });
        };
        let suspendState: Omit<IWaitState, "nodeId"> | undefined;

        try {
            const nodeType = NodeTypeService.getInstance().getNodeTypeStrict(node.nodeType);
            const inputs = context.resolveInputs(node.inputs as Record<string, unknown> | undefined);
            if (job.debug) run.inputs = inputs;

            const outcome = await nodeType.execute({
                workflow, node,
                config: (node.config ?? {}) as Record<string, unknown>,
                inputs, context, user, log,
                jobId: job._id,
                resuming: previousRuns.at(-1)?.status === "suspended",
                resumePayload: job.resume?.nodeId === node.id ? job.resume.payload : undefined,
            });

            run.branch = outcome.branch ?? DEFAULT_BRANCH;
            run.status = outcome.suspend ? "suspended" : "done";
            suspendState = outcome.suspend;
            // Publish only on the FINAL run: a suspended node re-executes
            // after the wake-up and must still be able to publish (outputs
            // under nodes.<id> are immutable once written).
            if (!outcome.suspend) {
                const outputs = outcome.outputs ?? {};
                context.publishNodeOutputs(node.id, outputs);
                if (job.debug) run.outputs = outputs;
            }
        } catch (e) {
            run.status = "failed";
            run.error = (e as Error).message;
            consoleError(`Workflow job ${job._id}: node "${node.id}" failed`, e);
        }
        run.endedAt = new Date();
        return { run, suspendState };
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
