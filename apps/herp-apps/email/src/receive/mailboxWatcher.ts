import type { Readable } from "node:stream";
import type { HerpMailSource, IMailbox, IMailboxSync, IMailboxSyncWrite } from "../mails/herpSource.js";
import type { ImapConnector, IImapSession } from "../imap/imapSession.js";
import type { IFolderState } from "./folderSync.js";
import type { MailIngest } from "./ingest.js";
import type { ISystemLog } from "./systemLog.js";
import { runInTenant } from "herp-connect";
import { statusOf } from "../mails/herpSource.js";
import { StoreError, syncFolder } from "./folderSync.js";
import { parseMail } from "./parseMail.js";

/**
 * @file Watches one mailbox: a lasting connection on the inbox that hears new
 * mail (IDLE) and reads it at once, and the Sent folder read in an interval
 * over a short connection of its own. A dropped connection comes back after a
 * growing pause; a failure goes into the mailbox's sync state and, once per
 * cause, into the system log. Everything runs in the mailbox's tenant.
 */

const INBOX = "INBOX";

/** Pauses before reconnecting: quick after a blip, then no more than every five minutes. */
const BACKOFF = [2_000, 5_000, 15_000, 60_000, 5 * 60_000];

/** A connection that lasted this long was a working one: the pauses start over, its next failure is told again. */
const STABLE_MS = 60_000;

/** How long "Fetch new mail" waits for a watcher that is between connections. */
const CONNECT_WAIT_MS = 10_000;

/** Progress is written after this many mails, and at the end of every sync. */
const SAVE_EVERY = 25;

/** A mail that fails to come in is tried on this many runs before it is passed over. */
const ATTEMPTS = 3;

/** Pauses before a failed inbox read is tried again — herp may be restarting, the server busy. */
const RETRY = [30_000, 2 * 60_000, 5 * 60_000, 15 * 60_000];

/**
 * Answers of herp that this one mail causes every time (a request it makes too large, values the
 * core refuses): trying again changes nothing, so the mail is passed over instead of blocking the
 * inbox. Anything else — no answer, 5xx, a missing right, a busy core — may pass and is retried.
 */
const MAIL_SPECIFIC = new Set([400, 413, 414, 422, 431]);

export interface IWatcherOptions {
    /** How far back a folder seen for the first time is read. */
    initialDays: number;
    /** How often the Sent folder is read. */
    sentIntervalMs: number;
    /** Waits between reconnects (replaceable in specs). */
    sleep?: (ms: number) => Promise<void>;
    /** The clock (replaceable in specs). */
    now?: () => number;
}

export interface IWatcherDeps {
    source: HerpMailSource;
    ingest: MailIngest;
    connect: ImapConnector;
    log: ISystemLog;
    options: IWatcherOptions;
}

/** What the task shows of a mailbox. */
export interface IMailboxStatus {
    mailbox: string;
    key: string;
    address: string;
    connected: boolean;
    lastSyncAt?: string;
    lastError?: string;
    inboxLastUid?: number;
    sentFolder?: string;
    sentLastUid?: number;
}

/** What a change of the mailbox record has to restart: the connection and what it reads. */
export function connectionOf(mailbox: IMailbox): string {
    return JSON.stringify({ address: mailbox.address, imap: mailbox.imap, tenant: mailbox.tenant });
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export class MailboxWatcher {

    private _running = false;
    private _session?: IImapSession;
    private _sync: IMailboxSync;
    private _inboxRun?: Promise<void>;
    private _inboxAgain = false;
    private _sentTimer?: NodeJS.Timeout;
    private _sentRun?: Promise<void>;
    private _unsaved = 0;
    private _wake?: () => void;
    private _retryTimer?: NodeJS.Timeout;
    private _retries = 0;
    /** Failed tries per mail (`folder:uid`), until it comes in or is passed over. */
    private readonly _attempts = new Map<string, number>();

    constructor(private _mailbox: IMailbox, private readonly _deps: IWatcherDeps) {
        this._sync = { ..._mailbox.sync };
    }

    public get mailbox(): IMailbox {
        return this._mailbox;
    }

    /** A new version of the mailbox record whose connection did not change (the sync state stays this watcher's). */
    public update(mailbox: IMailbox): void {
        this._mailbox = mailbox;
    }

    public start(): void {
        if (this._running) return;
        this._running = true;
        void this._connectLoop();
        this._scheduleSent(0);
    }

    /** Ends the watching; resolves once no read of this watcher writes to herp anymore. */
    public async stop(): Promise<void> {
        this._running = false;
        if (this._sentTimer) clearTimeout(this._sentTimer);
        if (this._retryTimer) clearTimeout(this._retryTimer);
        this._wake?.();
        await this._session?.logout();
        await Promise.all([this._inboxRun, this._sentRun]);
    }

    /** Reads both folders now — the task "Fetch new mail". */
    public async syncNow(): Promise<void> {
        if (!this._session?.usable) {
            this._wake?.();
            await this._waitForSession();
        }
        await Promise.all([this._requestInbox(), this._runSent()]);
    }

    public status(): IMailboxStatus {
        return {
            mailbox: this._mailbox.hid,
            key: this._mailbox.key,
            address: this._mailbox.address,
            connected: this._session?.usable === true,
            lastSyncAt: this._sync.lastSyncAt,
            lastError: this._sync.lastError,
            inboxLastUid: this._sync.inboxLastUid,
            sentFolder: this._sync.sentFolder,
            sentLastUid: this._sync.sentLastUid,
        };
    }


    private _now(): number {
        return this._deps.options.now?.() ?? Date.now();
    }

    /** Keeps an inbox connection: connect, read, listen until it drops, pause, again. */
    private async _connectLoop(): Promise<void> {
        const connection = `${this._mailbox.hid}:connection`;
        let attempt = 0;
        while (this._running) {
            let reason: Error | undefined;
            let connectedAt: number | undefined;
            try {
                const session = await this._deps.connect(this._mailbox, true);
                if (!this._running) {
                    await session.logout();
                    break;
                }
                this._session = session;
                connectedAt = this._now();
                session.onNewMail(() => { void this._requestInbox(); });
                void this._requestInbox();
                reason = await session.closed;
            } catch (e) {
                reason = e instanceof Error ? e : new Error(String(e));
            } finally {
                this._session = undefined;
            }
            if (!this._running) break;
            // Only a connection that held for a while resets the pauses: a server that takes the login
            // and drops at once is not retried every two seconds, nor told about every time.
            if (connectedAt !== undefined && this._now() - connectedAt >= STABLE_MS) {
                attempt = 0;
                this._deps.log.resolved(connection);
            }
            if (reason) await this._fail("connection", `The connection to ${this._mailbox.imap?.host ?? "the server"} failed: ${reason.message}`);
            await this._pause(BACKOFF[Math.min(attempt, BACKOFF.length - 1)] ?? 60_000);
            attempt++;
        }
    }

    /** A pause that `stop()` and the task cut short. */
    private _pause(ms: number): Promise<void> {
        const sleep = this._deps.options.sleep ?? defaultSleep;
        return new Promise<void>((resolve) => {
            this._wake = resolve;
            void sleep(ms).then(resolve);
        }).finally(() => { this._wake = undefined; });
    }

    /** Waits a little for the connection the loop is opening. */
    private async _waitForSession(): Promise<void> {
        const end = this._now() + CONNECT_WAIT_MS;
        while (this._running && !this._session?.usable && this._now() < end) await defaultSleep(200);
    }

    /**
     * Reads the inbox over the current connection; a call while it reads makes it read once more
     * afterwards. A read the dropped connection cut off is repeated over the new one.
     */
    private _requestInbox(): Promise<void> {
        if (this._inboxRun) {
            this._inboxAgain = true;
            return this._inboxRun;
        }
        this._inboxRun = (async () => {
            do {
                this._inboxAgain = false;
                const session = this._session;
                if (!session?.usable || !this._running) break;
                try {
                    await this._readFolder(session, INBOX, "in");
                    this._retries = 0;
                    if (this._retryTimer) {
                        clearTimeout(this._retryTimer);
                        this._retryTimer = undefined;
                    }
                } catch (e) {
                    if (this._session === session && session.usable) {
                        await this._fail("inbox", `Reading the inbox failed: ${messageOf(e)}`);
                        // No interval reads the inbox: a mail whose storing failed (herp restarting) is
                        // tried again after a pause, not only when the next mail happens to come.
                        this._retryInbox();
                    } else {
                        // Cut off by the drop: the new connection reads again; its own request may have come already.
                        this._inboxAgain = this._session !== undefined;
                    }
                }
            } while (this._inboxAgain && this._running);
        })().finally(() => { this._inboxRun = undefined; });
        return this._inboxRun;
    }

    private _retryInbox(): void {
        if (!this._running || this._retryTimer) return;
        const delay = RETRY[Math.min(this._retries, RETRY.length - 1)] ?? 15 * 60_000;
        this._retries++;
        this._retryTimer = setTimeout(() => {
            this._retryTimer = undefined;
            void this._requestInbox();
        }, delay);
    }

    /** Whether a mail that failed on this run gets another one: over a dropped connection always, else a few times. */
    private _retryable(session: IImapSession, folder: string, uid: number): boolean {
        if (!session.usable) return true;
        const key = `${folder}:${uid}`;
        const attempts = (this._attempts.get(key) ?? 0) + 1;
        this._attempts.set(key, attempts);
        if (attempts < ATTEMPTS) return true;
        this._attempts.delete(key);
        return false;
    }

    private _scheduleSent(delay: number): void {
        if (!this._running) return;
        this._sentTimer = setTimeout(() => {
            void this._runSent().finally(() => this._scheduleSent(this._deps.options.sentIntervalMs));
        }, delay);
    }

    /** Reads the Sent folder over a short connection; never two at once. */
    private _runSent(): Promise<void> {
        if (this._sentRun) return this._sentRun;
        this._sentRun = (async () => {
            let session: IImapSession | undefined;
            try {
                session = await this._deps.connect(this._mailbox);
                if (!this._running) return;
                // Asked every time: a folder the server renamed is found again.
                const folder = await session.findSentFolder() ?? this._sync.sentFolder;
                if (!folder) return;
                if (folder !== this._sync.sentFolder) this._sync = { ...this._sync, sentFolder: folder };
                await this._readFolder(session, folder, "out");
            } catch (e) {
                await this._fail("sent", `Reading the Sent folder failed: ${messageOf(e)}`);
            } finally {
                await session?.logout();
            }
        })().finally(() => { this._sentRun = undefined; });
        return this._sentRun;
    }

    /** Reads one folder's new mails into herp and remembers where it stopped. */
    private async _readFolder(session: IImapSession, folder: string, direction: "in" | "out"): Promise<void> {
        const mailbox = this._mailbox;
        const inbox = direction === "in";
        const state: IFolderState = inbox
            ? { uidValidity: this._sync.inboxUidValidity, lastUid: this._sync.inboxLastUid }
            : { uidValidity: this._sync.sentUidValidity, lastUid: this._sync.sentLastUid };
        await runInTenant(mailbox.tenant, async () => {
            const reached = await syncFolder(session.reader, folder, state, {
                initialDays: this._deps.options.initialDays,
                store: async (uid, source: Readable, uidValidity) => {
                    // A failed read goes back to syncFolder, which asks `retryable` whether to try again.
                    const mail = await parseMail(source);
                    try {
                        await this._deps.ingest.ingest({ mailbox, folder, uidValidity, uid, direction }, mail);
                    } catch (e) {
                        const status = statusOf(e);
                        if (status !== undefined && MAIL_SPECIFIC.has(status)) throw new Error(`herp refused mail ${uid} of "${folder}": ${messageOf(e)}`);
                        throw new StoreError(`Storing mail ${uid} of "${folder}" failed: ${messageOf(e)}`);
                    }
                    this._attempts.delete(`${folder}:${uid}`);
                },
                retryable: (uid) => this._retryable(session, folder, uid),
                progress: async (reached) => {
                    this._remember(inbox, reached);
                    if (++this._unsaved >= SAVE_EVERY) await this._save();
                },
                unreadable: (uid, error) => {
                    this._deps.log.error(`${mailbox.hid}:unreadable:${folder}:${uid}`, `Mailbox "${mailbox.key}": mail ${uid} of "${folder}" could not be read and was passed over: ${messageOf(error)}`);
                },
            });
            this._remember(inbox, reached);
            this._sync = { ...this._sync, lastSyncAt: new Date(this._now()).toISOString(), lastError: undefined };
            await this._save();
            this._deps.log.resolved(`${mailbox.hid}:${inbox ? "inbox" : "sent"}`);
        });
    }

    private _remember(inbox: boolean, reached: IFolderState): void {
        this._sync = inbox
            ? { ...this._sync, inboxUidValidity: reached.uidValidity, inboxLastUid: reached.lastUid }
            : { ...this._sync, sentUidValidity: reached.uidValidity, sentLastUid: reached.lastUid };
    }

    /**
     * Writes the sync state. A stopped watcher writes nothing: its successor (after a change of the
     * connection) owns the state now. A cleared entry goes as `null`, which the core takes as "empty"
     * — left out, it would keep its old value.
     */
    private async _save(): Promise<void> {
        if (!this._running) return;
        this._unsaved = 0;
        const current = this._sync;
        const sync: IMailboxSyncWrite = {
            inboxUidValidity: current.inboxUidValidity ?? null,
            inboxLastUid: current.inboxLastUid ?? null,
            sentFolder: current.sentFolder ?? null,
            sentUidValidity: current.sentUidValidity ?? null,
            sentLastUid: current.sentLastUid ?? null,
            lastSyncAt: current.lastSyncAt ?? null,
            lastError: current.lastError ?? null,
        };
        await runInTenant(this._mailbox.tenant, () => this._deps.source.saveSync(this._mailbox, sync));
    }

    /** A failure: into the sync state, and into the system log once per cause and part. */
    private async _fail(part: "connection" | "inbox" | "sent", message: string): Promise<void> {
        if (!this._running) return;
        this._sync = { ...this._sync, lastError: message };
        this._deps.log.error(`${this._mailbox.hid}:${part}`, `Mailbox "${this._mailbox.key}": ${message}`);
        await this._save().catch(() => undefined);
    }
}
