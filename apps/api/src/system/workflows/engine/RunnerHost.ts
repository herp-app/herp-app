import { randomUUID } from "crypto";
import type { IWorkflowJobRecord } from "./types.js";
import JobStore from "./JobStore.js";
import JobDocumentService from "./JobDocumentService.js";
import Engine from "./Engine.js";
import { logLeftovers } from "./jobLeftovers.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file The embedded workflow runner: polls, claims and executes jobs with a heartbeat, wakes
 * due delays, reclaims stale claims and ends a crashed execution (failed, keeping its progress;
 * effects it had taken stay flagged as its leftovers and go to the system log).
 */

const POLL_INTERVAL_MS = 5_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const STALE_CLAIM_MS = 60_000;
const MAX_CONCURRENT_JOBS = 4;

/**
 * The embedded runner: claims jobs from the store and executes them. The
 * engine never depends on WHO claims. This host runs inside the API process,
 * but an external runner app could later claim jobs with the same contract.
 * So the runner can move out without a change to the engine.
 *
 * Suspend-instead-of-block keeps the concurrency cap meaningful: waiting
 * jobs release their slot, so MAX_CONCURRENT_JOBS caps actual work, not
 * workflow lifetimes.
 *
 * KNOWN LIMIT (multi-instance live sync): the live trace projection
 * (JobDocumentService) is process-local. Because THIS embedded host runs in
 * the API process, its publish() calls reach the observers joined there.
 * Extracting the runner keeps the claim contract working unchanged, but the
 * live view then needs a cross-process channel into JobDocumentService —
 * see the note there.
 */
class RunnerHost {
    private static instance: RunnerHost;

    private readonly _instanceId = randomUUID();
    private _pollTimer?: NodeJS.Timeout;
    private _running = new Set<string>();
    private _draining = false;
    private _pokeRequested = false;

    public static getInstance(): RunnerHost {
        if (!RunnerHost.instance) {
            RunnerHost.instance = new RunnerHost();
        }
        return RunnerHost.instance;
    }

    private constructor() {}

    public start(): void {
        if (this._pollTimer) { return; }
        this._pollTimer = setInterval(() => void this.runPending(), POLL_INTERVAL_MS);
        this._pollTimer.unref?.();
        void this.runPending();
    }

    public stop(): void {
        if (this._pollTimer) { clearInterval(this._pollTimer); }
        this._pollTimer = undefined;
    }

    /** Nudge the claim loop (a trigger just created a job) without waiting
     *  for the next poll tick. A poke during an in-flight pass is remembered
     *  and honored right after it. */
    public poke(): void {
        if (!this._pollTimer) { return; }
        this._pokeRequested = true;
        void this.runPending();
    }

    /** Claim-and-execute until no claimable job is left. Queue-deferred jobs
     *  are excluded from re-claiming within the pass — releasing and
     *  immediately re-claiming the same job would busy-spin the runner. */
    public async runPending(): Promise<void> {
        if (this._draining) { return; }
        this._draining = true;
        try {
            do {
                this._pokeRequested = false;
                await JobStore.getInstance().reclaimStale(STALE_CLAIM_MS);
                await JobStore.getInstance().wakeDueDelays();
                const deferred: string[] = [];
                while (this._running.size < MAX_CONCURRENT_JOBS) {
                    const job = await JobStore.getInstance().claimNext(this._instanceId, deferred);
                    if (!job) { break; }
                    if (await this._deferForQueuePolicy(job)) {
                        deferred.push(job._id);
                        continue;
                    }
                    this._running.add(job._id);
                    void this._executeClaimed(job).finally(() => this._running.delete(job._id));
                }
            } while (this._pokeRequested);
        } catch (e) {
            consoleError("RunnerHost: claim loop failed", e);
        } finally {
            this._draining = false;
        }
    }

    /** Test helper: run jobs sequentially (awaited) until nothing is
     *  claimable, including queue successors that become claimable when
     *  their older sibling finishes. Bypasses the background pass, so call
     *  it only when the host is not started. */
    public async drainOnce(): Promise<void> {
        for (;;) {
            await JobStore.getInstance().wakeDueDelays();
            const deferred: string[] = [];
            let executedAny = false;
            for (;;) {
                const job = await JobStore.getInstance().claimNext(this._instanceId, deferred);
                if (!job) { break; }
                if (await this._deferForQueuePolicy(job)) {
                    deferred.push(job._id);
                    continue;
                }
                await this._executeClaimed(job);
                executedAny = true;
            }
            // A finished job may have unblocked a deferred queue sibling —
            // loop again; stop once a full pass executed nothing.
            if (!executedAny) { return; }
        }
    }

    /** Queue (chained) policy: a claimed job yields while an OLDER sibling on
     *  the same concurrency key is still active. Ties on createdAt break by
     *  _id so two same-millisecond jobs cannot both defer to each other. */
    private async _deferForQueuePolicy(job: IWorkflowJobRecord): Promise<boolean> {
        if (job.workflowSnapshot.concurrency?.policy !== "queue") { return false; }
        const siblings = await JobStore.getInstance().findActive(job.workflowHid, job.concurrencyKey);
        const olderActive = siblings.some(s => s._id !== job._id && (
            s.createdAt.getTime() < job.createdAt.getTime()
            || (s.createdAt.getTime() === job.createdAt.getTime() && s._id < job._id)
        ));
        if (!olderActive) { return false; }
        await JobStore.getInstance().release(job._id);
        return true;
    }

    private async _executeClaimed(job: IWorkflowJobRecord): Promise<void> {
        const heartbeat = setInterval(() => {
            void JobStore.getInstance().heartbeat(job._id, this._instanceId).then(alive => {
                // Claim lost (reclaimed as stale): stop heartbeating — the
                // engine's fenced writes make the stale execution a no-op.
                if (!alive) { clearInterval(heartbeat); }
            });
        }, HEARTBEAT_INTERVAL_MS);
        heartbeat.unref?.();
        try {
            await Engine.getInstance().executeJob(job, this._instanceId);
        } catch (e) {
            consoleError(`RunnerHost: job ${job._id} crashed`, e);
            // Progress-preserving terminal write: the engine persisted after
            // every node; this handler only holds the stale claim-time
            // snapshot and must not roll the job back to it.
            const failed = await JobStore.getInstance().failPreservingProgress(job._id, this._instanceId, (e as Error).message);
            if (failed) {
                try {
                    await WorkflowTaskService.getInstance().cancelForJob(job._id);
                } catch (taskError) {
                    consoleError(`RunnerHost: task cancel cascade for ${job._id} failed`, taskError);
                }
                // Mirror the terminal state into the live document (no-op
                // unless observed). Re-read on purpose: this handler only
                // holds the stale claim-time snapshot.
                const updated = await JobStore.getInstance().getById(job._id);
                if (updated) { JobDocumentService.getInstance().publish(updated); }
                // Crashed while running after taking effect (no undo ran), or inside the undo.
                if (updated?.leftovers?.cause === "crashed") { logLeftovers(updated, updated.leftovers); } else if (updated?.compensationIncomplete) { this._logInterruptedCompensation(updated); }
            }
        } finally {
            clearInterval(heartbeat);
        }
    }

    /** A crash inside the compensation sweep left the undo unfinished (JobStore.failPreservingProgress). */
    private _logInterruptedCompensation(job: IWorkflowJobRecord): void {
        try {
            SystemLogMessageService.getInstance().log({
                message: `Workflow "${job.workflowName}": job ${job._id} crashed while undoing its effects — records it created may still exist`,
                variant: "error",
                source: "server",
                details: `workflow ${job.workflowName} (job ${job._id}): an administrator must check them and resolve the job in the workflow's runs; `
                    + `until then its once-per-record trigger stays blocked. ${job.error ?? ""}`.trim(),
            });
        } catch (e) {
            consoleError(`RunnerHost: writing the system log for ${job._id} failed`, e);
        }
    }
}

export default RunnerHost;
