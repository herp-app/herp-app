import { Cron } from "croner";
import { randomUUID } from "crypto";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";

/** Lock collection used to coordinate runs across multiple API instances.
 *  Prefixed with `_` like other system-internal collections (`_migrations`)
 *  so it never collides with a content entity. */
const LOCK_COLLECTION = "_cronLocks";
/** Lock docs auto-expire after a day (TTL index) — they only dedupe a single
 *  tick, so they don't need to live longer. */
const LOCK_TTL_SECONDS = 24 * 60 * 60;

interface ICronLock {
    _id: string;
    instanceId: string;
    createdAt: Date;
}

export interface ICronJob {
    /** Unique id — used for the lock key and logging. */
    name: string;
    /** Cron expression, e.g. "0 3 * * *" (daily at 03:00). */
    schedule: string;
    handler: () => Promise<void> | void;
    /** Also run once at start() (deduped across instances by the minute). */
    runOnInit?: boolean;
}

interface IRegisteredJob extends ICronJob {
    cron?: Cron;
    /** In-memory overlap guard for this instance. */
    running: boolean;
    lastRun?: Date;
    lastError?: string;
    nextRun?: Date | null;
}

/**
 * Time-based job scheduler. Apps register jobs (cron expressions) in their
 * init; `start()` arms them. Multi-instance safe: each scheduled tick is run by
 * exactly one instance, claimed via a unique insert into `_cronLocks` (TTL
 * index cleans the lock docs). An in-memory guard additionally prevents a job
 * from overlapping itself on the same instance.
 */
class CronService {
    private static instance: CronService;
    private _jobs = new Map<string, IRegisteredJob>();
    private _instanceId = randomUUID();
    private _started = false;

    public static getInstance(): CronService {
        if (!CronService.instance) {
            CronService.instance = new CronService();
        }
        return CronService.instance;
    }

    private constructor() {}

    /** Prepare the lock collection (TTL index). Call once at boot. */
    public async init(): Promise<void> {
        try {
            const db = MongoAdapter.getInstance().getNativeDb();
            await db.collection<ICronLock>(LOCK_COLLECTION).createIndex(
                { createdAt: 1 },
                { expireAfterSeconds: LOCK_TTL_SECONDS },
            );
        } catch (e) {
            this._logError("cron:init", e);
        }
    }

    /** Register a job. Safe before or after start(); re-registering replaces.
     *  Throws on an invalid cron expression (validated eagerly, even before
     *  start) — a bad schedule must fail HERE, where callers like
     *  WorkflowTriggerService.syncScheduledTriggers catch per job, and never
     *  later in start() where it would take the whole boot down. */
    public register(job: ICronJob): void {
        // Pattern-only construction probe: validates the expression,
        // schedules nothing (paused, no callback, stopped right away).
        new Cron(job.schedule, { paused: true }).stop();
        this._jobs.get(job.name)?.cron?.stop();
        const registered: IRegisteredJob = { ...job, running: false };
        this._jobs.set(job.name, registered);
        if (this._started) { this._arm(registered); }
    }

    /** Remove a job and disarm its cron (e.g. its owning config was
     *  deleted). Unknown names are a no-op. */
    public unregister(name: string): void {
        this._jobs.get(name)?.cron?.stop();
        this._jobs.delete(name);
    }

    /** Arm all registered jobs. Defense in depth: one job that fails to arm
     *  is logged and disabled — it must not prevent the remaining jobs from
     *  arming or crash the boot. */
    public start(): void {
        if (this._started) { return; }
        this._started = true;
        for (const job of this._jobs.values()) {
            try {
                this._arm(job);
            } catch (e) {
                job.lastError = e instanceof Error ? e.message : String(e);
                this._logError(`cron:${job.name}:arm`, e);
            }
        }
    }

    /** Stop all jobs (graceful shutdown). */
    public stop(): void {
        for (const job of this._jobs.values()) { job.cron?.stop(); }
        this._started = false;
    }

    private _arm(job: IRegisteredJob): void {
        job.cron = new Cron(job.schedule, () => {
            const tick = job.cron?.currentRun() ?? new Date();
            void this._tick(job, tick);
        });
        job.nextRun = job.cron.nextRun();
        if (job.runOnInit) {
            // Round to the minute so near-simultaneous boots dedupe via the lock.
            const tick = new Date(Math.floor(Date.now() / 60000) * 60000);
            void this._tick(job, tick);
        }
    }

    private async _tick(job: IRegisteredJob, tick: Date): Promise<void> {
        if (job.running) { return; } // same-instance overlap guard
        if (!(await this._claim(job.name, tick))) { return; } // another instance has it
        job.running = true;
        job.lastRun = new Date();
        try {
            await job.handler();
            job.lastError = undefined;
        } catch (e) {
            job.lastError = e instanceof Error ? e.message : String(e);
            this._logError(`cron:${job.name}`, e);
        } finally {
            job.running = false;
            job.nextRun = job.cron?.nextRun() ?? null;
        }
    }

    /** Claim a (job, tick) via a unique insert. true → this instance runs it. */
    private async _claim(name: string, tick: Date): Promise<boolean> {
        try {
            const db = MongoAdapter.getInstance().getNativeDb();
            await db.collection<ICronLock>(LOCK_COLLECTION).insertOne({
                _id: `${name}@${tick.toISOString()}`,
                instanceId: this._instanceId,
                createdAt: new Date(),
            });
            return true;
        } catch (e: unknown) {
            // Duplicate key → another instance already claimed this tick.
            if ((e as { code?: number })?.code === 11000) { return false; }
            // On any other lock error, skip running (avoid double-run risk).
            this._logError(`cron:${name}:lock`, e);
            return false;
        }
    }

    private _logError(source: string, e: unknown): void {
        SystemLogMessageService.getInstance().log({
            message: `${source} failed`,
            variant: "error",
            source: "server",
            details: e instanceof Error ? (e.stack ?? e.message) : String(e),
        });
    }
}

export default CronService;
