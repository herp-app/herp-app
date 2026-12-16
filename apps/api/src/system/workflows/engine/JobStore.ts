import type { IWorkflowJobLeftovers, WorkflowJobStatusCounts, WorkflowPriority } from "herp-types";
import { WORKFLOW_JOB_STATUSES } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun, IWaitState, IWorkflowJobRecord, IWorkflowJobSummary, JobStatus } from "./types.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import { generateNewId } from "../../utils/idProvider/IdProvider.js";
import { jobLeftovers, logLeftovers } from "./jobLeftovers.js";
// Deferred use only (poke after an applied early resume) — the import cycle
// RunnerHost → JobStore is safe at evaluation time.
import RunnerHost from "./RunnerHost.js";

/**
 * @file The `workflow__jobs` store: job creation, atomic multi-runner claiming (normal jobs before
 * background jobs, background ones only for a runner with a free background slot), fenced progress
 * and terminal writes, suspend/resume delivery, cancellation, retention, the once-guard query and
 * the admin resolution of an incomplete compensation, and the run list (counts per status, job
 * summaries without trace and context). A job that ends without an undo after
 * taking effect (cancelled while pending/suspended, crashed while running) keeps its leftovers
 * flagged like a failed undo (jobLeftovers.ts).
 */

const COLLECTION = "workflow__jobs";

/** Statuses that occupy a concurrency slot for queue/drop/cancelRunning.
 *  Compensating jobs still hold their claim and finish momentarily — they
 *  count as active so a sibling cannot slip past drop/queue meanwhile. */
const ACTIVE_STATUSES: JobStatus[] = ["pending", "running", "suspended", "compensating"];

type TerminalJobStatus = Extract<JobStatus, "done" | "failed" | "cancelled" | "compensated">;

/** Finished jobs whose compensation could not undo everything (or that ended without an undo
 *  after taking effect) and that no admin resolved yet: their records may still exist (see
 *  IWorkflowJobRecord.compensationIncomplete). */
const UNRESOLVED_LEFTOVERS = { compensationIncomplete: true, compensationResolvedAt: { $exists: false } };

/** What blocks another run of a once-per-record trigger (findBlockingJobForTrigger): a job that
 *  still counts as "ran", or unresolved leftovers (a failed undo, or effects of a job cancelled or
 *  crashed without one). */
export interface ITriggerBlock {
    jobId: string;
    reason: "ran" | "leftovers";
}

/** The fields of a job the run list reads (JobStore.listSummaries). */
const SUMMARY_PROJECTION = {
    workflowHid: 1, workflowName: 1, bundle: 1, status: 1, priority: 1, concurrencyKey: 1,
    "workflowSnapshot.concurrency.policy": 1, debug: 1, timeoutSeconds: 1, triggeredByHid: 1,
    runAsHid: 1, error: 1, "waitState.nodeId": 1, "waitState.reason": 1, "waitState.wakeAt": 1,
    cancellationRequested: 1, compensationIncomplete: 1, leftovers: 1, compensationResolvedAt: 1,
    createdAt: 1, updatedAt: 1, startedAt: 1, endedAt: 1,
} as const;

/** A job read with SUMMARY_PROJECTION as the run list shows it. */
function toJobSummary(record: Partial<IWorkflowJobRecord>): IWorkflowJobSummary {
    const { workflowSnapshot, ...rest } = record;
    const policy = workflowSnapshot?.concurrency?.policy;
    return {
        ...rest,
        ...(policy ? { concurrencyPolicy: policy } : {}),
    } as IWorkflowJobSummary;
}

/**
 * Owns the `workflow__jobs` MongoDB collection. Raw collection (no content
 * schema): jobs are engine-internal runtime state needing atomic
 * multi-runner claiming, not user content.
 *
 * Claiming contract: triggers only create() jobs; any runner claims the next
 * claimable one atomically via findOneAndUpdate (pending → running). A
 * heartbeat keeps the claim alive; reclaimStale() returns jobs whose runner
 * died back to pending. This is what makes the runner extractable — an
 * external runner competes on the same collection with the same calls.
 */
class JobStore {
    private static instance: JobStore;

    public static getInstance(): JobStore {
        if (!JobStore.instance) {
            JobStore.instance = new JobStore();
        }
        return JobStore.instance;
    }

    private constructor() {}

    private _collection() {
        return MongoAdapter.getInstance().getNativeDb().collection<IWorkflowJobRecord>(COLLECTION);
    }

    public async init(): Promise<void> {
        const collection = this._collection();
        await collection.createIndex({ status: 1, createdAt: 1 });
        await collection.createIndex({ status: 1, priority: 1, createdAt: 1 });
        await collection.createIndex({ workflowHid: 1, concurrencyKey: 1, status: 1 });
        await collection.createIndex({ status: 1, claimHeartbeat: 1 });
    }

    public async create(args: {
        workflow: IWorkflow;
        context: IJobContext;
        triggerNodeRun: INodeRun;
        concurrencyKey?: string;
        runAsHid?: string;
        triggeredByHid?: string;
        /** Absent = normal. */
        priority?: WorkflowPriority;
    }): Promise<IWorkflowJobRecord> {
        const now = new Date();
        const record: IWorkflowJobRecord = {
            _id: generateNewId("WorkflowJob").toString(),
            workflowSnapshot: args.workflow,
            workflowHid: String(args.workflow._hid),
            workflowName: args.workflow.name,
            bundle: String(args.workflow.bundle),
            status: "pending",
            concurrencyKey: args.concurrencyKey,
            priority: args.priority ?? "normal",
            context: args.context,
            nodeRuns: [args.triggerNodeRun],
            runAsHid: args.runAsHid,
            triggeredByHid: args.triggeredByHid,
            debug: args.workflow.debug === true,
            timeoutSeconds: args.workflow.timeout,
            createdAt: now,
            updatedAt: now,
        };
        await this._collection().insertOne(record);
        return record;
    }

    /** Atomically claim the next claimable job: pending, not waiting for a
     *  wake-up in the future, and — for queue policy — without an older
     *  active sibling on the same concurrency key (checked by the caller
     *  before execution; the claim itself stays a single atomic op). The
     *  oldest normal job comes first; the oldest background job only when no
     *  normal job is claimable and the runner has a background slot free
     *  (`background: false` leaves them waiting). */
    public async claimNext(instanceId: string, excludeIds?: string[], options?: { background?: boolean }): Promise<IWorkflowJobRecord | undefined> {
        // Jobs stored before priorities existed carry none and are normal.
        const normal = await this._claimNext(instanceId, excludeIds, { $in: [null, "normal"] });
        if (normal || options?.background === false) { return normal; }
        return this._claimNext(instanceId, excludeIds, "background");
    }

    private async _claimNext(instanceId: string, excludeIds: string[] | undefined, priority: WorkflowPriority | { $in: Array<WorkflowPriority | null> }): Promise<IWorkflowJobRecord | undefined> {
        const now = new Date();
        const result = await this._collection().findOneAndUpdate(
            {
                status: "pending",
                priority,
                ...(excludeIds && excludeIds.length > 0 ? { _id: { $nin: excludeIds } } : {}),
                $or: [
                    { "waitState.wakeAt": { $exists: false } },
                    { "waitState.wakeAt": { $lte: now } },
                ],
            },
            {
                $set: {
                    status: "running",
                    claimedBy: instanceId,
                    claimHeartbeat: now,
                    updatedAt: now,
                },
                // First claim wins: a re-claim after reclaimStale must not
                // reset the job's timeout window.
                $min: { startedAt: now },
            },
            { sort: { createdAt: 1 }, returnDocument: "after" },
        );
        return result ?? undefined;
    }

    /** Raise a waiting background job to normal: a normal start joined it or
     *  waits for it (coalesce, queue). A job that already runs keeps its
     *  priority. Returns whether the job was raised. */
    public async raisePriority(id: string): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, status: "pending", priority: "background" },
            { $set: { priority: "normal", updatedAt: new Date() } },
        );
        return result.modifiedCount === 1;
    }

    /** Release a claimed job back to pending (e.g. queue policy: an older
     *  sibling is still active). */
    public async release(id: string): Promise<void> {
        await this._collection().updateOne(
            { _id: id },
            {
                $set: { status: "pending", updatedAt: new Date() },
                $unset: { claimedBy: "", claimHeartbeat: "", startedAt: "" },
            },
        );
    }

    public async heartbeat(id: string, instanceId: string): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, claimedBy: instanceId, status: "running" },
            { $set: { claimHeartbeat: new Date(), updatedAt: new Date() } },
        );
        // matchedCount, not modifiedCount: a same-millisecond heartbeat writes
        // an identical date and would otherwise read as a lost claim.
        return result.matchedCount === 1;
    }

    /** Persist execution progress (context + trace) after each node. Fenced
     *  by the claim: returns false when this runner no longer owns the job
     *  (reclaimed as stale) — the caller must abort execution. */
    public async saveProgress(id: string, instanceId: string, args: { context: IJobContext; nodeRuns: INodeRun[] }): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, claimedBy: instanceId, status: "running" },
            {
                $set: { context: args.context, nodeRuns: args.nodeRuns, updatedAt: new Date() },
                // The resume delivery is one-shot: consumed by the first
                // persisted progress after the wake-up.
                $unset: { resume: "" },
            },
        );
        return result.matchedCount === 1;
    }

    /** Refuses (returns false) when the claim is lost OR cancellation was
     *  requested meanwhile — a cancelled job must never park as suspended
     *  (nothing would ever look at its flag again). */
    public async suspend(id: string, instanceId: string, args: { context: IJobContext; nodeRuns: INodeRun[]; waitState: IWaitState }): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, claimedBy: instanceId, status: "running", cancellationRequested: { $ne: true } },
            {
                $set: {
                    status: "suspended",
                    context: args.context,
                    nodeRuns: args.nodeRuns,
                    waitState: args.waitState,
                    updatedAt: new Date(),
                },
                // startedAt is cleared like in release(): suspended/waiting
                // time is excluded from the timeout window —
                // the next claim's $min starts a fresh active segment.
                $unset: { claimedBy: "", claimHeartbeat: "", startedAt: "" },
            },
        );
        if (result.matchedCount !== 1) { return false; }

        // Apply a buffered early callback (resume() raced the suspend while
        // the job was still running): when its token matches the freshly
        // persisted wait state, wake the job right away — atomically, so a
        // concurrent regular resume cannot double-deliver.
        const applied = await this._collection().updateOne(
            {
                _id: id,
                status: "suspended",
                earlyResume: { $exists: true },
                "waitState.token": { $exists: true },
                $expr: { $eq: ["$earlyResume.token", "$waitState.token"] },
            },
            [
                {
                    $set: {
                        status: "pending",
                        resume: { nodeId: "$waitState.nodeId", payload: "$earlyResume.payload" },
                        updatedAt: "$$NOW",
                    },
                },
                { $unset: ["waitState", "earlyResume"] },
            ],
        );
        if (applied.modifiedCount === 1) { RunnerHost.getInstance().poke(); }
        return true;
    }

    /** Wake a suspended job without a payload (tests/admin). */
    public async wake(id: string): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, status: "suspended" },
            { $set: { status: "pending", updatedAt: new Date() }, $unset: { waitState: "" } },
        );
        return result.modifiedCount === 1;
    }

    /** Resume a suspended job with a payload for the waiting node. When the
     *  wait state carries a correlation token, the caller MUST present it —
     *  external callbacks can never wake foreign jobs by id alone.
     *
     *  Early callbacks: an app can call back while the node's HTTP call is
     *  still in flight (the job is `running`, the suspend not yet persisted).
     *  Such a resume is BUFFERED and reports true (accepted for delivery);
     *  the token is verified against the wait state when the suspend lands
     *  (see suspend()), preserving the non-leaking refusal semantics. */
    public async resume(id: string, args: { token?: string; payload: Record<string, unknown> }): Promise<boolean> {
        const job = await this.getById(id);
        if (!job) { return false; }
        if (job.status === "running" && args.token) {
            const buffered = await this._collection().updateOne(
                { _id: id, status: "running" },
                { $set: { earlyResume: { token: args.token, payload: args.payload }, updatedAt: new Date() } },
            );
            if (buffered.matchedCount === 1) { return true; }
            // The job left "running" between the read and the buffer write
            // (the suspend just landed) — retry on the fresh state. Bounded:
            // every retry requires another concurrent status transition.
            return this.resume(id, args);
        }
        if (job.status !== "suspended" || !job.waitState) { return false; }
        // Token-less waits (delays) are woken exclusively by wakeDueDelays —
        // without this, any caller knowing a job id could wake them early
        // with an arbitrary payload.
        if (!job.waitState.token || job.waitState.token !== args.token) { return false; }

        const result = await this._collection().updateOne(
            {
                _id: id, status: "suspended",
                "waitState.token": args.token,
            },
            {
                $set: {
                    status: "pending",
                    resume: { nodeId: job.waitState.nodeId, payload: args.payload },
                    updatedAt: new Date(),
                },
                $unset: { waitState: "" },
            },
        );
        return result.modifiedCount === 1;
    }

    /** Wake all delay-suspended jobs whose wakeAt has passed. Called by the
     *  runner's poll loop; the pipeline update copies the waiting nodeId into
     *  the resume channel atomically. */
    public async wakeDueDelays(now: Date = new Date()): Promise<number> {
        const result = await this._collection().updateMany(
            { status: "suspended", "waitState.reason": "delay", "waitState.wakeAt": { $lte: now } },
            [
                {
                    $set: {
                        status: "pending",
                        resume: { nodeId: "$waitState.nodeId", payload: {} },
                        updatedAt: "$$NOW",
                    },
                },
                { $unset: "waitState" },
            ],
        );
        return result.modifiedCount;
    }

    /**
     * Fenced transition running → compensating BEFORE the compensation sweep
     * deletes anything: a stale runner whose job was reclaimed meanwhile gets
     * `false` here and must not compensate records of a job another runner is
     * legitimately re-executing. finish() completes the compensating job.
     */
    public async beginCompensation(id: string, instanceId: string): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, claimedBy: instanceId, status: "running" },
            { $set: { status: "compensating", updatedAt: new Date() } },
        );
        return result.matchedCount === 1;
    }

    public async finish(id: string, instanceId: string, status: TerminalJobStatus, args: {
        context: IJobContext;
        nodeRuns: INodeRun[];
        error?: string;
        /** The compensation sweep could not undo everything — or no undo ran
         *  over the effects in `leftovers`. */
        compensationIncomplete?: boolean;
        leftovers?: IWorkflowJobLeftovers;
    }): Promise<boolean> {
        const result = await this._collection().updateOne(
            // "compensating": the failure path transitions there (fenced)
            // before its sweep and finishes as failed/compensated afterwards.
            { _id: id, claimedBy: instanceId, status: { $in: ["running", "compensating"] } },
            {
                $set: {
                    status,
                    context: args.context,
                    nodeRuns: args.nodeRuns,
                    error: args.error,
                    ...(args.compensationIncomplete ? { compensationIncomplete: true } : {}),
                    ...(args.leftovers ? { leftovers: args.leftovers } : {}),
                    endedAt: new Date(),
                    updatedAt: new Date(),
                },
                $unset: { claimedBy: "", claimHeartbeat: "", resume: "", earlyResume: "" },
            },
        );
        return result.matchedCount === 1;
    }

    /** Crash-path terminal write: marks the job failed WITHOUT touching the
     *  persisted context/nodeRuns — the engine already saved progress after
     *  every node, and the crash handler only holds the stale claim-time
     *  snapshot. Fenced like every post-claim write. A crash inside the
     *  compensation sweep (status `compensating`) left the undo unfinished —
     *  and its trace unstored, so nobody can tell what was undone: the job is
     *  flagged compensationIncomplete. A crash while running runs no undo at
     *  all: persisted runs that took effect stay as the job's `leftovers`
     *  ("crashed") and flag it as well — the caller reports them. Effects of a
     *  run that was not persisted yet (the node that crashed, an unfinished
     *  loop) are not known. */
    public async failPreservingProgress(id: string, instanceId: string, error: string): Promise<boolean> {
        if (await this._finishPreserving({ _id: id, claimedBy: instanceId, status: "compensating" }, "failed", error, { compensationIncomplete: true })) { return true; }
        const running = { _id: id, claimedBy: instanceId, status: "running" as const };
        // The crashed engine wrote its last progress already; while this
        // runner holds the claim nobody else writes the runs.
        const job = await this._collection().findOne(running);
        if (!job) { return false; }
        const leftovers = jobLeftovers("crashed", job.nodeRuns, job.context);
        return this._finishPreserving(running, "failed", error, { compensationIncomplete: leftovers !== undefined, leftovers });
    }

    /** Terminal write of the status alone (plus error and end time), keeping
     *  the last persisted context/nodeRuns: the crash path, and the engine's
     *  last resort when not even a compacted terminal state can be stored —
     *  the job must never stay `running` (a reclaim would re-run its nodes). */
    public async finishPreservingProgress(
        id: string, instanceId: string, status: TerminalJobStatus, error?: string, compensationIncomplete = false, leftovers?: IWorkflowJobLeftovers,
    ): Promise<boolean> {
        // "compensating" too: a crash inside the compensation sweep must
        // not strand the job in a non-terminal status forever.
        return this._finishPreserving({ _id: id, claimedBy: instanceId, status: { $in: ["running", "compensating"] } }, status, error, { compensationIncomplete, leftovers });
    }

    private async _finishPreserving(
        filter: { _id: string; claimedBy: string; status: JobStatus | { $in: JobStatus[] } },
        status: TerminalJobStatus,
        error: string | undefined,
        flags: { compensationIncomplete: boolean; leftovers?: IWorkflowJobLeftovers },
    ): Promise<boolean> {
        const result = await this._collection().updateOne(filter, {
            $set: {
                status, error,
                ...(flags.compensationIncomplete ? { compensationIncomplete: true } : {}),
                ...(flags.leftovers ? { leftovers: flags.leftovers } : {}),
                endedAt: new Date(), updatedAt: new Date(),
            },
            $unset: { claimedBy: "", claimHeartbeat: "" },
        });
        return result.matchedCount === 1;
    }

    public async requestCancel(id: string): Promise<boolean> {
        const result = await this._collection().updateOne(
            { _id: id, status: { $in: ["pending", "running", "suspended"] } },
            { $set: { cancellationRequested: true, updatedAt: new Date() } },
        );
        if (result.matchedCount !== 1) { return false; }
        // Pending/suspended jobs have no runner polling the flag — transition
        // them terminally right away (running jobs cancel between nodes).
        await this._cancelUnclaimed(id);
        return true;
    }

    /** Terminal cancel of a pending/suspended job. Cancelling runs no undo:
     *  persisted runs that took effect (e.g. records created before a user
     *  task suspended the job) stay as its `leftovers` ("cancelled"), flagged
     *  and reported like a failed undo. Read-then-write, fenced on the read
     *  status and the number of runs (the trace only grows): a concurrent
     *  transition (resume, claim) or progress fails the write and the loop
     *  decides again on the fresh state — bounded, every retry needs another
     *  concurrent write, and once cancellation is requested a claimed job
     *  cannot park again (suspend refuses), the engine then ends it cancelled
     *  itself. */
    private async _cancelUnclaimed(id: string): Promise<void> {
        for (;;) {
            const job = await this.getById(id);
            if (!job || (job.status !== "pending" && job.status !== "suspended")) { return; }
            const leftovers = jobLeftovers("cancelled", job.nodeRuns, job.context);
            const now = new Date();
            const result = await this._collection().updateOne(
                { _id: id, status: job.status, nodeRuns: { $size: job.nodeRuns.length } },
                {
                    $set: {
                        status: "cancelled", endedAt: now, updatedAt: now,
                        ...(leftovers ? { compensationIncomplete: true, leftovers } : {}),
                    },
                    $unset: { waitState: "" },
                },
            );
            if (result.matchedCount !== 1) { continue; }
            if (leftovers) { logLeftovers(job, leftovers); }
            return;
        }
    }

    public async getById(id: string): Promise<IWorkflowJobRecord | undefined> {
        return await this._collection().findOne({ _id: id }) ?? undefined;
    }

    /** Is cancellation requested? Cheap poll the engine does between nodes. */
    public async isCancellationRequested(id: string): Promise<boolean> {
        const doc = await this._collection().findOne({ _id: id }, { projection: { cancellationRequested: 1 } });
        return doc?.cancellationRequested === true;
    }

    /** Active jobs (pending/running/suspended) of a workflow, optionally per
     *  concurrency key — the concurrency policies decide on this. */
    public async findActive(workflowHid: string, concurrencyKey?: string): Promise<IWorkflowJobRecord[]> {
        return this._collection()
            .find({
                workflowHid,
                status: { $in: ACTIVE_STATUSES },
                ...(concurrencyKey !== undefined ? { concurrencyKey } : {}),
            })
            .sort({ createdAt: 1 })
            .toArray();
    }

    /** Return running jobs with a stale heartbeat to pending so another
     *  runner picks them up (crashed/partitioned runner). Progress persisted
     *  after each node makes the re-run resume, not restart. */
    public async reclaimStale(staleMs: number): Promise<number> {
        const cutoff = new Date(Date.now() - staleMs);
        const result = await this._collection().updateMany(
            { status: "running", claimHeartbeat: { $lt: cutoff } },
            {
                $set: { status: "pending", updatedAt: new Date() },
                $unset: { claimedBy: "", claimHeartbeat: "" },
            },
        );
        return result.modifiedCount;
    }

    /** Retention: hard-delete terminally finished jobs (done/failed/
     *  cancelled/compensated) that ended before the cutoff. Active jobs
     *  (pending/running/suspended) are never touched — a long-suspended job
     *  outliving the retention window is by design. Unresolved leftovers of
     *  an incomplete compensation stay too: the job is what blocks the
     *  once-guard until an admin resolves it. */
    public async purgeFinished(cutoff: Date): Promise<number> {
        const result = await this._collection().deleteMany({
            status: { $in: ["done", "failed", "cancelled", "compensated"] },
            endedAt: { $lt: cutoff },
            $nor: [UNRESOLVED_LEFTOVERS],
        });
        return result.deletedCount;
    }

    /** Admin resolution of an incomplete compensation (or of the leftovers of
     *  a job cancelled or crashed after taking effect): the leftovers were
     *  checked, the job stops blocking its once-per-record trigger (and
     *  retention may purge it). Only a flagged, not yet resolved job matches. */
    public async resolveCompensation(id: string, userHid: string): Promise<boolean> {
        const now = new Date();
        const result = await this._collection().updateOne(
            { _id: id, ...UNRESOLVED_LEFTOVERS },
            { $set: { compensationResolvedAt: now, compensationResolvedByHid: userHid, updatedAt: now } },
        );
        return result.matchedCount === 1;
    }

    /** How many jobs have each status, of all workflows or of one. Every status is present. */
    public async countByStatus(filter: { workflowHid?: string }): Promise<WorkflowJobStatusCounts> {
        const groups = await this._collection().aggregate<{ _id: JobStatus; count: number }>([
            { $match: filter.workflowHid ? { workflowHid: filter.workflowHid } : {} },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]).toArray();
        const counts = Object.fromEntries(WORKFLOW_JOB_STATUSES.map(status => [status, 0])) as WorkflowJobStatusCounts;
        for (const group of groups) {
            if (group._id in counts) { counts[group._id] = group.count; }
        }
        return counts;
    }

    /**
     * The run list: jobs newest first as summaries, paged, with the number of all matching jobs.
     * The trace, the context and the workflow snapshot stay in the database (only the snapshot's
     * concurrency policy is read), and of the wait state only what the job waits for, never its
     * correlation token or payload.
     */
    public async listSummaries(
        filter: Partial<Pick<IWorkflowJobRecord, "workflowHid" | "status">>,
        page: { limit: number; skip: number },
    ): Promise<{ data: IWorkflowJobSummary[]; total: number }> {
        const query = {
            ...(filter.workflowHid ? { workflowHid: filter.workflowHid } : {}),
            ...(filter.status ? { status: filter.status } : {}),
        };
        const [records, total] = await Promise.all([
            this._collection()
                .find(query, { projection: SUMMARY_PROJECTION })
                .sort({ createdAt: -1, _id: -1 })
                .skip(page.skip)
                .limit(page.limit)
                .toArray(),
            this._collection().countDocuments(query),
        ]);
        return { data: records.map(toJobSummary), total };
    }

    public async list(filter: Partial<Pick<IWorkflowJobRecord, "workflowHid" | "status">>, limit = 50): Promise<IWorkflowJobRecord[]> {
        return this._collection()
            .find(filter)
            .sort({ createdAt: -1 })
            .limit(limit)
            .toArray();
    }

    /**
     * Once-guard of external triggers: the job THIS trigger node created for
     * THIS record that blocks another run — one that still counts as "ran"
     * (active or done), else a finished one whose compensation could not
     * undo everything — or that was cancelled or crashed after taking effect
     * without any undo — and that no admin resolved yet ("leftovers": its
     * records may still exist, a retry could duplicate them). Failed,
     * cancelled and fully compensated runs without leftovers do not block a
     * retry. The trigger's done-run is seeded at job creation, so a
     * just-created job is immediately visible to the query.
     */
    public async findBlockingJobForTrigger(workflowHid: string, triggerNodeId: string, contentId: string): Promise<ITriggerBlock | undefined> {
        const occurrence = {
            workflowHid,
            "context.trigger.contentId": contentId,
            nodeRuns: { $elemMatch: { nodeId: triggerNodeId } },
        };
        const ran = await this._collection().findOne(
            { ...occurrence, status: { $in: [...ACTIVE_STATUSES, "done"] } },
            { projection: { _id: 1 } },
        );
        if (ran) { return { jobId: ran._id, reason: "ran" }; }
        const leftovers = await this._collection().findOne({ ...occurrence, ...UNRESOLVED_LEFTOVERS }, { projection: { _id: 1 } });
        return leftovers ? { jobId: leftovers._id, reason: "leftovers" } : undefined;
    }
}

export default JobStore;
