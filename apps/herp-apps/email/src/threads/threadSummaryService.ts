import type { IAppTaskResponse } from "herp-types";
import type { IEventSocket } from "../receive/receiveService.js";
import type { ISystemLog } from "../receive/systemLog.js";
import type { IRecomputeResult, MailboxNames, Tenant, ThreadSummaries } from "./threadSummary.js";
import { isHidOfType } from "herp-types";
import { MAIL_TYPE } from "../mails/herpSource.js";
import { SummaryRefusedError } from "./threadSummary.js";

/**
 * @file Keeps the conversation summaries in line with the mails, without a
 * workflow: it follows the mail records through the content events of herp's
 * `/events` socket and recomputes the conversation a mail belongs to — once
 * per burst (an import, a fold, a workflow that writes every mail of a
 * conversation), one recompute after the other per conversation. The socket
 * names the mail, not its values: a mail seen before is known by its
 * conversation, and a mail that left it shows when that conversation's mails
 * are listed again, so it is read then and its new conversation follows; an
 * unknown mail is read once — a removed one too: the core keeps it, and it
 * still names the conversation it no longer counts in. The app's own summary
 * writes are conversation events, which this listener does not hear — no echo.
 * The mailbox names a summary carries are read once per burst (while any
 * recompute is waiting or under way, and for the max wait at most, so steady
 * traffic still sees a renamed mailbox) and once per run of the task.
 *
 * Events the socket missed (a reconnect, a restart, the moment before the
 * first connect) are caught up from the mails written since; the task
 * "Recompute conversations" walks every conversation of every tenant, which
 * fills the summaries after an update and repairs anything else. A refused
 * read or write (the permission is missing) is told once in the system log
 * and not tried again; any other failure is, after a pause.
 */

/** The content event of a mail record, as the socket delivers it. */
interface IMailEvent {
    action?: unknown;
    payload?: { content?: unknown; data?: unknown };
}

export interface IThreadSummaryOptions {
    /** Quiet time after a mail event before its conversation is recomputed. Default 1.5 s. */
    debounceMs?: number;
    /** A conversation written to without a pause is recomputed at the latest after this long. Default 10 s. */
    maxWaitMs?: number;
    /** Reads and writes to herp under way at once. Default 4. */
    concurrency?: number;
    /** Pauses before a failed recompute is tried again; after the last one it is left to the next event. */
    retryMs?: number[];
    /** How far back the mails written are read at the start, for the events of a restart. Default 10 minutes. */
    startCatchUpMs?: number;
    /** The clock (replaceable in specs). */
    now?: () => number;
}

export interface IThreadSummaryDeps {
    summaries: ThreadSummaries;
    /** Opens the socket of the mail events. */
    events: () => IEventSocket;
    log: ISystemLog;
    options?: IThreadSummaryOptions;
}

/** How a run of "Recompute conversations" stands. */
export interface IRecomputeStatus {
    running: boolean;
    startedAt?: string;
    finishedAt?: string;
    /** Tenants whose conversations were listed. */
    tenants: number;
    /** Conversations found. */
    threads: number;
    /** Conversations recomputed — changed or not. */
    checked: number;
    /** Conversations whose summary was written. */
    changed: number;
    /** Conversations that could not be recomputed. */
    failed: number;
    /** Why the run ended early or failed. */
    error?: string;
}

/** The subjects a refused read or write is told under in the system log — once, until one of its kind works again. */
const REFUSED_SUBJECT = { read: "threads:summary-read-refused", write: "threads:summary-refused" } as const;

/** Mails remembered by their conversation at most; the oldest are forgotten first. */
const MAX_KNOWN = 50_000;

/** A reconnect reads the mails written from a while before the last event on: the core's clock may differ. */
const CATCH_UP_MARGIN_MS = 5 * 60_000;

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function tenantOfEvent(entry: IMailEvent): Tenant {
    const data = entry.payload?.data;
    const tenant = data && typeof data === "object" ? (data as { tenant?: unknown }).tenant : undefined;
    return typeof tenant === "string" && tenant.length > 0 ? tenant : null;
}

/** The task's answer: done once no run is under way, with the share of the conversations done. */
export function recomputeResponse(status: IRecomputeStatus): IAppTaskResponse<IRecomputeStatus> {
    const percentage = status.running && status.threads > 0 ? ((status.checked + status.failed) / status.threads) * 100 : undefined;
    return { done: !status.running, data: status, ...(percentage !== undefined ? { percentage } : {}) };
}

/** Runs at most `max` pieces of work at once; the others wait in order. */
class Limiter {
    private _active = 0;
    private readonly _waiting: Array<() => void> = [];

    constructor(private readonly _max: number) {}

    public async run<T>(work: () => Promise<T>): Promise<T> {
        if (this._active < this._max) this._active++;
        else await new Promise<void>((resolve) => { this._waiting.push(resolve); });
        try {
            return await work();
        } finally {
            // The slot passes to the next in line, or is freed.
            const next = this._waiting.shift();
            if (next) next();
            else this._active--;
        }
    }
}

/** The conversation each mail was last seen in, and the other way round — bounded, oldest out first. */
class KnownPlaces {
    private readonly _threadOf = new Map<string, { thread: string; tenant: Tenant }>();
    private readonly _mailsOf = new Map<string, Set<string>>();

    constructor(private readonly _max: number) {}

    public get(mail: string): { thread: string; tenant: Tenant } | undefined {
        return this._threadOf.get(mail);
    }

    public mailsOf(thread: string): string[] {
        return [...(this._mailsOf.get(thread) ?? [])];
    }

    public set(mail: string, thread: string, tenant: Tenant): void {
        // Set anew, so the mail moves to the young end.
        this.delete(mail);
        this._threadOf.set(mail, { thread, tenant });
        const mails = this._mailsOf.get(thread) ?? new Set<string>();
        mails.add(mail);
        this._mailsOf.set(thread, mails);
        while (this._threadOf.size > this._max) {
            const oldest = this._threadOf.keys().next().value;
            if (oldest === undefined) break;
            this.delete(oldest);
        }
    }

    public delete(mail: string): void {
        const known = this._threadOf.get(mail);
        if (!known) return;
        this._threadOf.delete(mail);
        const mails = this._mailsOf.get(known.thread);
        mails?.delete(mail);
        if (mails?.size === 0) this._mailsOf.delete(known.thread);
    }
}

export class ThreadSummaryService {

    private _running = false;
    /** Set by stop(): a run of the task ends at the next conversation. */
    private _closed = false;
    private _socket?: IEventSocket;
    /** When the socket was last heard (an event or a connect), for the catch-up after a reconnect. */
    private _lastHeard = 0;
    /** Conversations waiting for their recompute, by hid. */
    private readonly _pending = new Map<string, { tenant: Tenant; timer: NodeJS.Timeout; firstAt: number }>();
    /** The recompute under way per conversation: the next one of it waits for it. */
    private readonly _chains = new Map<string, Promise<IRecomputeResult>>();
    /** Failed recomputes in a row per conversation. */
    private readonly _attempts = new Map<string, number>();
    /** Mails being read for their conversation. */
    private readonly _reading = new Set<string>();
    private readonly _known = new KnownPlaces(MAX_KNOWN);
    /**
     * The mailbox names of the burst under way and when they were first asked for; dropped once no
     * recompute waits or runs, and replaced once older than the max wait.
     */
    private _burstNames?: { names: MailboxNames; since: number };
    private readonly _limit: Limiter;
    private _run?: IRecomputeStatus;
    private _walk?: Promise<void>;

    private readonly _debounceMs: number;
    private readonly _maxWaitMs: number;
    private readonly _concurrency: number;
    private readonly _retryMs: number[];
    private readonly _startCatchUpMs: number;
    private readonly _now: () => number;

    constructor(private readonly _deps: IThreadSummaryDeps) {
        const options = _deps.options ?? {};
        this._debounceMs = options.debounceMs ?? 1_500;
        this._maxWaitMs = options.maxWaitMs ?? 10_000;
        this._concurrency = Math.max(1, options.concurrency ?? 4);
        this._retryMs = options.retryMs ?? [10_000, 60_000, 5 * 60_000];
        this._startCatchUpMs = options.startCatchUpMs ?? 10 * 60_000;
        this._now = options.now ?? Date.now;
        this._limit = new Limiter(this._concurrency);
    }

    public start(): void {
        if (this._running || this._closed) return;
        this._running = true;
        const socket = this._deps.events();
        this._socket = socket;
        socket.on("connect", () => {
            // A reconnect may have missed events; the first connect, the mails written between the start's
            // own catch-up and the subscription (the receiver ingests right from the start).
            const since = this._lastHeard - CATCH_UP_MARGIN_MS;
            this._lastHeard = this._now();
            this._catchUpQuietly(since);
        });
        socket.on("log", (entry: IMailEvent) => this._onEvent(entry));
        this._lastHeard = this._now();
        this._catchUpQuietly(this._lastHeard - this._startCatchUpMs);
    }

    public async stop(): Promise<void> {
        this._running = false;
        this._closed = true;
        this._socket?.disconnect();
        for (const pending of this._pending.values()) clearTimeout(pending.timer);
        this._pending.clear();
        await Promise.allSettled([...this._chains.values(), ...(this._walk ? [this._walk] : [])]);
    }

    /** "Recompute conversations": starts a run over every conversation of every tenant, unless one is under way. */
    public recomputeAll(): IRecomputeStatus {
        if (this._run?.running) return this.status();
        const run: IRecomputeStatus = { running: true, startedAt: new Date(this._now()).toISOString(), tenants: 0, threads: 0, checked: 0, changed: 0, failed: 0 };
        this._run = run;
        this._walk = this._walkAll(run)
            .catch((error: unknown) => {
                run.error = messageOf(error);
                console.warn(`[email] Recomputing the conversations failed: ${run.error}`);
            })
            .finally(() => {
                run.running = false;
                run.finishedAt = new Date(this._now()).toISOString();
            });
        return this.status();
    }

    /** How the last run of the task stands. */
    public status(): IRecomputeStatus {
        return this._run ? { ...this._run } : { running: false, tenants: 0, threads: 0, checked: 0, changed: 0, failed: 0 };
    }


    private _onEvent(entry: IMailEvent): void {
        const mail = typeof entry.payload?.content === "string" ? entry.payload.content : undefined;
        if (!this._running || !isHidOfType(mail, MAIL_TYPE)) return;
        this._lastHeard = this._now();
        // A known mail: its conversation is recomputed, and should the mail have left it, the listing
        // there shows it and the mail is read for its new one.
        const known = this._known.get(mail);
        if (known) {
            this._schedule(known.thread, known.tenant);
            return;
        }
        // An unknown mail is read, a removed one too: the core keeps it with its conversation.
        this._locate(mail, tenantOfEvent(entry));
    }

    /** Reads which conversation a mail is in and schedules that one; `left` is the one it was missing from. */
    private _locate(mail: string, tenant: Tenant, left?: string): void {
        if (!this._running || this._reading.has(mail)) return;
        this._reading.add(mail);
        this._limit.run(() => this._deps.summaries.placeOf(mail, tenant))
            .then((place) => {
                if (!place?.thread) return;
                // A removed mail counts nowhere any more: its conversation is recomputed, the mail not remembered.
                if (!place.deleted) this._known.set(mail, place.thread, tenant);
                // Back in the conversation it was just listed missing from: a write in between, whose
                // own event follows — or removed from it, which that recompute already saw. Recomputing
                // that one again here could go round in circles.
                if (place.thread !== left) this._schedule(place.thread, tenant);
            })
            .catch((error: unknown) => {
                console.warn(`[email] The conversation of the mail ${mail} could not be read: ${messageOf(error)}`);
            })
            .finally(() => this._reading.delete(mail));
    }

    /** A conversation's recompute after a quiet `delay`, pushed back by further events up to the max wait. */
    private _schedule(thread: string, tenant: Tenant, delay = this._debounceMs): void {
        if (!this._running) return;
        const now = this._now();
        const pending = this._pending.get(thread);
        if (pending) clearTimeout(pending.timer);
        const firstAt = pending?.firstAt ?? now;
        const wait = pending ? Math.min(delay, Math.max(0, firstAt + this._maxWaitMs - now)) : delay;
        const timer = setTimeout(() => this._fire(thread), wait);
        this._pending.set(thread, { tenant, timer, firstAt });
    }

    private _fire(thread: string): void {
        const pending = this._pending.get(thread);
        if (!pending) return;
        this._pending.delete(thread);
        // A failure is handled in _recompute; nothing is left for this caller.
        this._recompute(thread, pending.tenant).catch(() => undefined);
    }

    /**
     * One conversation's recompute, after the one of it under way, within the limit of work at once;
     * the mailbox names come from `names` (a run of the task), else from the burst's.
     */
    private _recompute(thread: string, tenant: Tenant, names?: MailboxNames): Promise<IRecomputeResult> {
        const before = this._chains.get(thread);
        const mailboxNames = names ?? this._namesOfBurst();
        const work = () => this._limit.run(() => this._deps.summaries.recompute(thread, tenant, mailboxNames));
        const next = before ? before.then(work, work) : work();
        this._chains.set(thread, next);
        next.then((result) => {
            this._attempts.delete(thread);
            // The reads worked; a refused write is cleared only by a write that worked.
            this._deps.log.resolved(REFUSED_SUBJECT.read);
            if (result.outcome === "changed") this._deps.log.resolved(REFUSED_SUBJECT.write);
            this._reconcile(thread, tenant, result.mails);
        }, (error: unknown) => this._failed(thread, tenant, error))
            .finally(() => {
                if (this._chains.get(thread) === next) this._chains.delete(thread);
                // The burst is over: the next one reads the mailboxes again (a renamed one shows).
                if (this._chains.size === 0 && this._pending.size === 0) this._burstNames = undefined;
            });
        return next;
    }

    /**
     * The burst's mailbox names: kept while recomputes follow each other, read anew once older than
     * the max wait — under steady mail traffic the burst never ends, and a renamed mailbox must show.
     */
    private _namesOfBurst(): MailboxNames {
        const now = this._now();
        if (!this._burstNames || now - this._burstNames.since >= this._maxWaitMs) {
            this._burstNames = { names: this._deps.summaries.mailboxNames(), since: now };
        }
        return this._burstNames.names;
    }

    /** Remembers the mails listed under a conversation; a mail known there but no longer listed is looked for. */
    private _reconcile(thread: string, tenant: Tenant, mails: string[]): void {
        const listed = new Set(mails);
        for (const mail of this._known.mailsOf(thread)) {
            if (listed.has(mail)) continue;
            this._known.delete(mail);
            this._locate(mail, tenant, thread);
        }
        for (const mail of mails) this._known.set(mail, thread, tenant);
    }

    private _failed(thread: string, tenant: Tenant, error: unknown): void {
        if (error instanceof SummaryRefusedError) {
            // Nothing a retry changes: told once, until one of its kind works again.
            this._attempts.delete(thread);
            this._deps.log.error(REFUSED_SUBJECT[error.operation], error.message, `Conversation ${error.record}`);
            return;
        }
        const attempt = this._attempts.get(thread) ?? 0;
        const delay = this._retryMs[attempt];
        if (delay === undefined || !this._running) {
            this._attempts.delete(thread);
            console.warn(`[email] The summary of the conversation ${thread} could not be worked out, left to the next change: ${messageOf(error)}`);
            return;
        }
        this._attempts.set(thread, attempt + 1);
        console.warn(`[email] The summary of the conversation ${thread} could not be worked out, again in ${delay / 1000} s: ${messageOf(error)}`);
        this._schedule(thread, tenant, delay);
    }

    /** The conversations of the mails written since `since`, recomputed — and the one a mail left, when known. */
    private async _catchUp(since: number): Promise<void> {
        const iso = new Date(since).toISOString();
        for (const tenant of await this._limit.run(() => this._deps.summaries.tenants())) {
            if (!this._running) return;
            const mails = await this._limit.run(() => this._deps.summaries.mailsWrittenSince(iso, tenant));
            for (const mail of mails) {
                const known = this._known.get(mail.hid);
                if (known && known.thread !== mail.thread) this._schedule(known.thread, known.tenant);
                if (!mail.thread) continue;
                this._known.set(mail.hid, mail.thread, tenant);
                this._schedule(mail.thread, tenant);
            }
        }
    }

    private _catchUpQuietly(since: number): void {
        this._catchUp(since).catch((error: unknown) => {
            console.warn(`[email] Catching up on the mails written meanwhile failed; "Recompute conversations" brings the summaries in line: ${messageOf(error)}`);
        });
    }

    /** Lists every tenant's conversations, then recomputes them a few at a time; a refused write ends the run. */
    private async _walkAll(run: IRecomputeStatus): Promise<void> {
        const work: Array<{ thread: string; tenant: Tenant }> = [];
        for (const tenant of await this._deps.summaries.tenants()) {
            if (this._closed) return;
            const threads = await this._deps.summaries.threads(tenant);
            run.tenants++;
            run.threads += threads.length;
            for (const thread of threads) work.push({ thread, tenant });
        }
        let next = 0;
        let refused: SummaryRefusedError | undefined;
        // Every conversation of the run reads a mailbox's name from the same cache.
        const names = this._deps.summaries.mailboxNames();
        const worker = async (): Promise<void> => {
            while (!this._closed && !refused) {
                const item = work[next++];
                if (!item) return;
                try {
                    const result = await this._recompute(item.thread, item.tenant, names);
                    run.checked++;
                    if (result.outcome === "changed") run.changed++;
                } catch (error) {
                    run.failed++;
                    if (error instanceof SummaryRefusedError) refused = error;
                }
            }
        };
        await Promise.all(Array.from({ length: this._concurrency }, () => worker()));
        if (refused) run.error = refused.message;
        else if (this._closed) run.error = "The app stopped before every conversation was recomputed";
    }
}
