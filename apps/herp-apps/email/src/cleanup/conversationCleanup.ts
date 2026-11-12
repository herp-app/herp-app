import type { IAppTaskResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { ISystemLog } from "../receive/systemLog.js";
import { CONTENT_TYPE_ROOT, contentTypeOf, joinType } from "herp-types";
import { runInTenant } from "herp-connect";
import { statusOf } from "../mails/herpSource.js";

/**
 * @file The task "Clean up old conversations": a conversation nobody took up is removed when its
 * last mail is older than a number of days (the setting cleanup.olderThanDays, default 90). The
 * conversation and its mails must also have come into herp before that time. The date of a mail
 * comes from its header, and an old mail can arrive today (moved from an archive folder, or a wrong
 * clock of the sender).
 *
 * Nobody took it up when it has no linked records (not on the conversation and not on any of its
 * mails), is not assigned (not the conversation and no mail), has no assignees and no category, and
 * no mail of it is still being sent. Then its mails are removed one by one and the conversation
 * last. When a new mail joined the conversation meanwhile, the conversation stays.
 * Removing is the core's soft delete: the records stay in the database with `deleted: true`.
 *
 * A mail that has no place on the mail server (no `mailImapKey`) keeps its conversation: herp holds
 * the only copy. This is a mail herp sent from a mailbox without IMAP, with "save to Sent" off, or
 * whose copy did not reach the Sent folder.
 *
 * Storing mails (the watchers) runs at the same time. So each conversation is checked and removed
 * inside the tenant's queue of the stores (`serialize`, MailIngest.exclusive). Right before the
 * removal the mails are listed once more: a mail that left the conversation in between is not
 * removed, and a mail that joined it keeps the conversation. A herp send can still add a mail at
 * any time. Such a mail keeps the conversation as well, and a reply to a removed mail or
 * conversation starts a new conversation (MailService).
 *
 * The number of days is never below the import window (receive.initialDays) plus one day: a mail
 * removed inside that window could be imported again when a folder is read once more.
 *
 * A run walks every tenant like the other tasks. It starts in the background, and its status tells
 * how far it is. A conversation that fails is counted and the run goes on. At the end the run writes
 * one system log entry for all of them. A refused permission (403) ends the run with one entry that
 * names the permission. The app can also run it once a day by itself (setting cleanup.automatic).
 */

/** A tenant by hid; `null` is the installation's default tenant. */
type Tenant = string | null;

interface ITenantOptions {
    tenant?: string | null;
}

/** The slices of herp-connect's content client the cleanup needs (mockable in specs). */
export interface ICleanupContentClient {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString, options?: ITenantOptions): Promise<T>;
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: ITenantOptions): Promise<IListResponse<T>>;
    deleteRaw<T extends IValues>(id: string, options?: ITenantOptions): Promise<T>;
}

/** How a run of "Clean up old conversations" stands. */
export interface ICleanupStatus {
    running: boolean;
    startedAt?: string;
    finishedAt?: string;
    /** The days a conversation must be quiet before it is removed, after the clamp to the import window. */
    olderThanDays: number;
    /** Conversations whose last mail is before this time are looked at. */
    cutoff?: string;
    /** Tenants walked. */
    tenants: number;
    /** Conversations older than the cutoff. */
    found: number;
    /** Conversations checked so far: kept, removed or failed. */
    checked: number;
    /** Conversations removed. */
    deletedConversations: number;
    /** Mails removed with them. */
    deletedMails: number;
    /** Conversations that could not be checked or removed. */
    failed: number;
    /** Why the run ended early or failed. */
    error?: string;
}

export interface ICleanupDeps {
    content: ICleanupContentClient;
    /** Every tenant of the installation, by hid (HerpMailSource.tenants). */
    tenants: () => Promise<string[]>;
    log: ISystemLog;
    /** The setting cleanup.olderThanDays. Default 90. */
    olderThanDays?: number;
    /** The import window, the setting receive.initialDays. Default 30. */
    initialDays?: number;
    /** The clock, for specs. */
    now?: () => number;
    /**
     * Runs the check and removal of one conversation so that no mail is stored in the tenant
     * meanwhile (MailIngest.exclusive). Called in the conversation's tenant. Default: runs it as it is.
     */
    serialize?: <T>(work: () => Promise<T>) => Promise<T>;
}

const BUNDLE = "email";

/** Default of cleanup.olderThanDays. */
export const DEFAULT_OLDER_THAN_DAYS = 90;

/** Default of receive.initialDays, as in index.ts. */
const DEFAULT_INITIAL_DAYS = 30;

/** Records per page; the core caps a page at 500. */
export const PAGE = 500;

const DAY_MS = 24 * 60 * 60_000;

/** The automatic run: the first one some minutes after the start, then once a day. */
const FIRST_RUN_AFTER_MS = 10 * 60_000;
const RUN_EVERY_MS = DAY_MS;

const OLDEST_FIRST = JSON.stringify({ createdAt: 1 });

/** Fields of `mailThread`. Links, assignment, assignees and category may not exist in an older config: missing counts as empty. */
const THREAD_LAST_DATE = "threadLastDate";
const THREAD_LINKS = "threadLinks";
const THREAD_ASSIGNMENT = "threadAssignment";
const THREAD_ASSIGNEES = "threadAssignees";
const THREAD_CATEGORY = "threadCategory";

/** Fields of `mail`. */
const MAIL_THREAD = "mailThread";
const MAIL_LINKS = "mailLinks";
const MAIL_ASSIGNMENT = "mailAssignment";
const MAIL_STATUS = "mailStatus";
const MAIL_DATE = "mailDate";
const MAIL_IMAP_KEY = "mailImapKey";

/** When a record came into herp (a field of every record). */
const CREATED_AT = "createdAt";

const ASSIGNED = "assigned";
const SENDING = "sending";

/** Subjects of the system log entries. Fixed, so one entry stands for a whole run. */
const CLAMP_SUBJECT = "cleanup:olderThanDays";
const RUN_SUBJECT = "cleanup";
const REFUSED_SUBJECT = "cleanup:refused";
const FAILED_SUBJECT = "cleanup:failed";

/** How many hids of failed conversations the log entry names. */
const FAILED_NAMED = 5;

/** The permissions the cleanup needs (see manifest.yml). */
const READ_PERMISSION = `read on ${joinType(CONTENT_TYPE_ROOT, BUNDLE)}`;
const deletePermission = (entity: string): string => `delete on ${contentTypeOf(BUNDLE, entity)}`;

/** A call herp refused (403). No other conversation can work either, so the run ends. */
export class CleanupRefusedError extends Error {}

/** A 403 turned into a CleanupRefusedError that names the missing permission. Other errors pass as they came. */
function refusedOr(error: unknown, permission: string): unknown {
    if (statusOf(error) !== 403) return error;
    return new CleanupRefusedError(`Cleaning up old conversations was refused (403): the E-Mail app lacks the permission ${permission}. `
        + `Update the app so its permissions are granted again.`);
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * The days the cleanup really uses: the setting (default 90), but at least one day more than the
 * import window. `clamped` tells that the setting asked for less.
 */
export function cleanupDays(olderThanDays: number | undefined, initialDays: number | undefined): { days: number; clamped: boolean } {
    const window = typeof initialDays === "number" && Number.isFinite(initialDays) && initialDays > 0 ? Math.ceil(initialDays) : 0;
    const minimum = window + 1;
    const wanted = typeof olderThanDays === "number" && Number.isFinite(olderThanDays) ? olderThanDays : DEFAULT_OLDER_THAN_DAYS;
    return wanted < minimum ? { days: minimum, clamped: true } : { days: wanted, clamped: false };
}

/**
 * Whether a raw value holds something: a text that is not empty, a list with one such entry, an
 * object with one such value. A new and still empty row of a list does not count.
 */
export function hasValue(value: unknown): boolean {
    if (value === undefined || value === null) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.some(hasValue);
    if (typeof value === "object") return Object.values(value).some(hasValue);
    return true;
}

/** Why the conversation's own fields keep it, or undefined when they do not. */
export function threadKeeps(thread: IValues): string | undefined {
    if (hasValue(thread[THREAD_LINKS])) return "links";
    if (thread[THREAD_ASSIGNMENT] === ASSIGNED) return "assigned";
    if (hasValue(thread[THREAD_ASSIGNEES])) return "assignees";
    if (hasValue(thread[THREAD_CATEGORY])) return "category";
    return undefined;
}

/**
 * Why one of the mails keeps the conversation, or undefined when none does. The mails are checked
 * as well as the conversation: its summary may not have caught up with them yet.
 */
export function mailsKeep(mails: IValues[], cutoff: string): string | undefined {
    const cutoffTime = Date.parse(cutoff);
    const recent = (value: unknown): boolean => {
        const time = typeof value === "string" ? Date.parse(value) : NaN;
        return !Number.isNaN(time) && time >= cutoffTime;
    };
    for (const mail of mails) {
        // Only in herp: removing it would lose the mail for good.
        if (!hasValue(mail[MAIL_IMAP_KEY])) return "onlyInHerp";
        if (hasValue(mail[MAIL_LINKS])) return "links";
        if (mail[MAIL_ASSIGNMENT] === ASSIGNED) return "assigned";
        if (mail[MAIL_STATUS] === SENDING) return "sending";
        if (recent(mail[MAIL_DATE])) return "recent";
        // An old mail that came into herp only lately: nobody had the time to take it up.
        if (recent(mail[CREATED_AT])) return "arrived";
    }
    return undefined;
}

/** The task's answer: done once no run is under way, with the share of the conversations checked. */
export function cleanupResponse(status: ICleanupStatus): IAppTaskResponse<ICleanupStatus> {
    const percentage = status.running && status.found > 0 ? (status.checked / status.found) * 100 : undefined;
    return { done: !status.running, data: status, ...(percentage !== undefined ? { percentage } : {}) };
}

export class ConversationCleanup {

    private readonly _days: number;
    private readonly _clamped: boolean;
    private readonly _requested: number | undefined;
    private readonly _initialDays: number;
    private _clampTold = false;
    private _run?: ICleanupStatus;
    private _walk?: Promise<void>;
    private _timer?: ReturnType<typeof setTimeout>;
    /** Set by stop(): a run ends at the next conversation, and no timer starts another. */
    private _closed = false;
    /** The conversations of the current run that failed, and the first error, for one log entry at the end. */
    private _failedHids: string[] = [];
    private _firstFailure?: string;

    constructor(private readonly _deps: ICleanupDeps) {
        this._requested = _deps.olderThanDays;
        this._initialDays = _deps.initialDays ?? DEFAULT_INITIAL_DAYS;
        const { days, clamped } = cleanupDays(_deps.olderThanDays, this._initialDays);
        this._days = days;
        this._clamped = clamped;
    }

    /** The days a conversation must be quiet before it is removed. */
    public get olderThanDays(): number {
        return this._days;
    }

    /** Starts a run over the conversations of every tenant, unless one is under way. */
    public start(): ICleanupStatus {
        if (this._run?.running || this._closed) return this.status();
        this._tellClamp();
        const now = this._deps.now?.() ?? Date.now();
        const run: ICleanupStatus = {
            running: true,
            startedAt: new Date(now).toISOString(),
            olderThanDays: this._days,
            cutoff: new Date(now - this._days * DAY_MS).toISOString(),
            tenants: 0, found: 0, checked: 0, deletedConversations: 0, deletedMails: 0, failed: 0,
        };
        this._run = run;
        this._walk = this._walkAll(run)
            .catch((error: unknown) => {
                run.error = messageOf(error);
                if (error instanceof CleanupRefusedError) this._deps.log.error(REFUSED_SUBJECT, run.error);
                else this._deps.log.error(RUN_SUBJECT, `Cleaning up old conversations failed: ${run.error}`);
            })
            .finally(() => {
                this._tellOutcome(run);
                run.running = false;
                run.finishedAt = new Date(this._deps.now?.() ?? Date.now()).toISOString();
                console.info(`[email] Clean up of old conversations: ${run.deletedConversations} conversations and ${run.deletedMails} mails removed, ${run.failed} failed`);
            });
        return this.status();
    }

    /** How the last run stands. */
    public status(): ICleanupStatus {
        return this._run
            ? { ...this._run }
            : { running: false, olderThanDays: this._days, tenants: 0, found: 0, checked: 0, deletedConversations: 0, deletedMails: 0, failed: 0 };
    }

    /** Runs the cleanup by itself: the first time after `firstAfterMs`, then every `everyMs`. */
    public schedule(firstAfterMs = FIRST_RUN_AFTER_MS, everyMs = RUN_EVERY_MS): void {
        if (this._timer || this._closed) return;
        const next = (delay: number): void => {
            this._timer = setTimeout(() => {
                this.start();
                next(everyMs);
            }, delay);
            // The timer alone does not keep the process alive.
            this._timer.unref?.();
        };
        next(firstAfterMs);
    }

    /** Stops the timer and ends a run at the next conversation. */
    public async stop(): Promise<void> {
        this._closed = true;
        if (this._timer) clearTimeout(this._timer);
        this._timer = undefined;
        await this._walk?.catch(() => undefined);
    }


    /** Tells once that the setting asked for fewer days than the import window allows. */
    private _tellClamp(): void {
        if (!this._clamped || this._clampTold) return;
        this._clampTold = true;
        this._deps.log.error(
            CLAMP_SUBJECT,
            `The setting cleanup.olderThanDays (${this._requested}) is inside the import window of ${this._initialDays} days. Conversations are cleaned up after ${this._days} days instead.`,
        );
    }

    /**
     * Tells the failed conversations of a run in one entry. A run that went through clears the
     * earlier entries, so the next failure is told again.
     */
    private _tellOutcome(run: ICleanupStatus): void {
        const failedHids = this._failedHids;
        this._failedHids = [];
        if (failedHids.length > 0) {
            const named = failedHids.slice(0, FAILED_NAMED).join(", ");
            const more = failedHids.length > FAILED_NAMED ? ` and ${failedHids.length - FAILED_NAMED} more` : "";
            this._deps.log.error(
                FAILED_SUBJECT,
                `${failedHids.length} old conversations could not be cleaned up (${named}${more}). The first error: ${this._firstFailure ?? ""}`,
            );
        } else {
            this._deps.log.resolved(FAILED_SUBJECT);
        }
        this._firstFailure = undefined;
        if (run.error === undefined) {
            this._deps.log.resolved(RUN_SUBJECT);
            this._deps.log.resolved(REFUSED_SUBJECT);
        }
    }

    /**
     * Lists the old conversations of every tenant first — removing them while paging would move the
     * pages — then checks and removes them one by one.
     */
    private async _walkAll(run: ICleanupStatus): Promise<void> {
        const cutoff = run.cutoff ?? new Date().toISOString();
        const tenants = await this._deps.tenants();
        const work: Array<{ thread: string; tenant: Tenant }> = [];
        for (const tenant of tenants.length > 0 ? tenants : [null]) {
            if (this._closed) return;
            run.tenants++;
            const threads = await runInTenant(tenant ?? undefined, () => this._oldThreads(tenant, cutoff));
            run.found += threads.length;
            for (const thread of threads) {
                // Kept by its own fields: no need to read it again.
                if (threadKeeps(thread) !== undefined) run.checked++;
                else work.push({ thread: String(thread._hid), tenant });
            }
        }
        for (const item of work) {
            if (this._closed) {
                run.error = "The app stopped before every conversation was checked";
                return;
            }
            try {
                const result = await runInTenant(item.tenant ?? undefined, () => this._serialize(() => this._cleanUp(item.thread, item.tenant, cutoff)));
                run.deletedMails += result.mails;
                if (result.conversation) run.deletedConversations++;
            } catch (error) {
                run.failed++;
                run.checked++;
                // Refused: every other conversation would be refused too. start() tells it once.
                if (error instanceof CleanupRefusedError) throw error;
                this._failedHids.push(item.thread);
                this._firstFailure ??= messageOf(error);
                console.warn(`[email] The old conversation ${item.thread} could not be cleaned up: ${messageOf(error)}`);
                continue;
            }
            run.checked++;
        }
    }

    /**
     * The conversations of a tenant whose last mail is before the cutoff and that came into herp
     * before it as well, oldest record first.
     */
    private async _oldThreads(tenant: Tenant, cutoff: string): Promise<IValues[]> {
        return this._all("mailThread", { [THREAD_LAST_DATE]: { $lt: cutoff }, [CREATED_AT]: { $lt: cutoff } }, tenant);
    }

    /**
     * Checks one conversation once more as it is now and removes it with its mails when nobody took
     * it up. Returns the number of mails removed and whether the conversation was removed too.
     */
    private async _cleanUp(hid: string, tenant: Tenant, cutoff: string): Promise<{ mails: number; conversation: boolean }> {
        const kept = { mails: 0, conversation: false };
        const thread = await this._read(() => this._deps.content.getRaw<IValues>(hid, undefined, { tenant }));
        if (thread.deleted === true) return kept;
        const lastDate = typeof thread[THREAD_LAST_DATE] === "string" ? Date.parse(thread[THREAD_LAST_DATE]) : NaN;
        if (Number.isNaN(lastDate) || lastDate >= Date.parse(cutoff)) return kept;
        if (threadKeeps(thread) !== undefined) return kept;
        const mails = await this._all("mail", { [MAIL_THREAD]: { $eq: hid } }, tenant);
        if (mailsKeep(mails, cutoff) !== undefined) return kept;
        // Listed once more right before the removal. A mail that joined meanwhile keeps the
        // conversation. A mail that left it (folded into another one) is not in the list and stays.
        const listed = new Set(mails.map((mail) => String(mail._hid)));
        const again = await this._all("mail", { [MAIL_THREAD]: { $eq: hid } }, tenant);
        if (again.some((mail) => !listed.has(String(mail._hid)))) return kept;
        if (mailsKeep(again, cutoff) !== undefined) return kept;
        // The mails first: a conversation left behind by a failure is found again on the next run.
        for (const mail of again) await this._delete(String(mail._hid), "mail", tenant);
        // A reply that arrived meanwhile joined the conversation: it stays for the new mail.
        const newcomers = await this._all("mail", { [MAIL_THREAD]: { $eq: hid } }, tenant);
        if (newcomers.length > 0) return { mails: again.length, conversation: false };
        await this._delete(hid, "mailThread", tenant);
        return { mails: again.length, conversation: true };
    }

    /** Runs the work through `serialize`, or as it is when there is none. */
    private _serialize<T>(work: () => Promise<T>): Promise<T> {
        return this._deps.serialize ? this._deps.serialize(work) : work();
    }

    /** A read; a 403 becomes a CleanupRefusedError. */
    private async _read<T>(call: () => Promise<T>): Promise<T> {
        try {
            return await call();
        } catch (error) {
            throw refusedOr(error, READ_PERMISSION);
        }
    }

    /** Removes one record; a 403 becomes a CleanupRefusedError that names the delete permission. */
    private async _delete(hid: string, entity: string, tenant: Tenant): Promise<void> {
        try {
            await this._deps.content.deleteRaw<IValues>(hid, { tenant });
        } catch (error) {
            throw refusedOr(error, deletePermission(entity));
        }
    }

    /** Every record of a filter, page by page. */
    private async _all(entity: string, fields: Record<string, Record<string, unknown>>, tenant: Tenant): Promise<IValues[]> {
        const all: IValues[] = [];
        const filter = JSON.stringify({ fields });
        for (let skip = 0; ; skip += PAGE) {
            const found = await this._read(() => this._deps.content.listRaw<IValues>(BUNDLE, entity, { filter, sort: OLDEST_FIRST, limit: PAGE, skip }, { tenant }));
            all.push(...found.data);
            // `length` is the total the filter matches; a short page is the last one either way.
            if (found.data.length < PAGE || skip + found.data.length >= found.length) return all;
        }
    }
}
