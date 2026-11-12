import type { Readable } from "node:stream";
import type { HerpMailSource, IMailbox, IMailboxSync, IMailboxSyncWrite } from "../mails/herpSource.js";
import type { ImapConnector, IImapSession } from "../imap/imapSession.js";
import type { IFolderState } from "./folderSync.js";
import type { IIngestOptions, IngestOutcome, MailIngest } from "./ingest.js";
import type { IStoredTags } from "./keywordSync.js";
import type { ISystemLog } from "./systemLog.js";
import type { ITagResolver, ITagVocabulary } from "./tagVocabulary.js";
import { runInTenant } from "herp-connect";
import { statusOf } from "../mails/herpSource.js";
import { imapKeyOf } from "../imap/imapKey.js";
import { StoreError, parseUidSet, syncFolder, uidSet } from "./folderSync.js";
import { keywordPass } from "./keywordSync.js";
import { matchesRule, passesInbox } from "./keywords.js";
import { parseMail } from "./parseMail.js";
import { importReplies } from "./sentReplies.js";
import { MailTagVocabulary } from "./tagVocabulary.js";

/**
 * @file Watches one mailbox: a lasting connection on the inbox that hears new
 * mail (IDLE) and reads it at once, and the Sent folder read in an interval
 * over a short connection of its own. A dropped connection comes back after a
 * growing pause; a failure goes into the mailbox's sync state and, once per
 * cause, into the system log. Everything runs in the mailbox's tenant.
 *
 * The mailbox's import rule decides which inbox mails come in: by their flags
 * before the download (junk never), by the X-Spam-Flag header after it. With
 * a rule other than "all" a sent mail comes in only when it matches the rule
 * or belongs to a conversation herp has. After every read of a folder — and
 * when the server pushes changed flags of the inbox — a keyword pass brings
 * the tags into herp (keywordSync). Under a rule other than "all" it also
 * reads an inbox mail that got its tag later, and so does the first pass after
 * a rule change. The rule of the last pass and the inbox mails already read
 * once are kept in the sync state: a restart neither misses a rule change nor
 * downloads a spam mail, or a mail deleted in herp, again. Under "all" no mail
 * is read late: the rule left nothing out, and a mail missing in herp was
 * deleted there. When an inbox mail comes in under a rule, the next read of
 * the Sent folder looks for the sent replies to it that its cursor already
 * passed (sentReplies). A failing pass is logged and does not stop receiving.
 *
 * The tags are terms of the vocabulary "mailTags" (tagVocabulary): each read
 * of a folder is one pass of the vocabulary, read at most once. Each read
 * first makes sure the vocabulary exists (asked until it was found once), so
 * the mailbox form can offer its terms before any mail has a tag. Under the
 * rule "keyword" the pass reads the terms at its start, and the rule's tag is
 * matched through them (its label, a key the core made another way). A mail
 * whose tags cannot be found comes in without them; the watcher keeps its UID
 * per folder (`untagged`), and the keyword passes bring the tags in once the
 * vocabulary works again.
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

/** The inbox UIDs kept as read once (the newest); an older one may be downloaded once more, nothing worse. */
const MAX_READ = 2_000;

/** Mails kept per folder as stored without their tags (the newest); an older one keeps no tags. */
const MAX_UNTAGGED = 2_000;

/** Message-IDs waiting for the reply lookup of the Sent folder; more are dropped until it ran. */
const MAX_REPLY_LOOKUPS = 500;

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
    /** The vocabulary of the tags, shared by the watchers; left out, the watcher keeps its own. */
    tags?: ITagVocabulary;
}

/** What the watcher remembers of a folder between keyword passes; it starts over on a new UIDVALIDITY or rule. */
interface IKeywordMemory {
    uidValidity: string;
    rule: string;
    /** The flags seen per UID (see keywordSync). */
    seen: Map<number, string>;
}

/** The import rule as one value, to notice a change. */
function ruleOf(mailbox: IMailbox): string {
    return `${mailbox.importRule}:${mailbox.importRule === "keyword" ? mailbox.importTag?.trim().toLowerCase() ?? "" : ""}`;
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
    private _sentAgain = false;
    private _unsaved = 0;
    private _wake?: () => void;
    private _retryTimer?: NodeJS.Timeout;
    private _retries = 0;
    /** Failed tries per mail (`folder:uid`), until it comes in or is passed over. */
    private readonly _attempts = new Map<string, number>();
    /**
     * Inbox mails downloaded once (by UID, for one UIDVALIDITY), saved as `inboxRead`. The late import
     * of a keyword pass does not download them again: spam by its header, unreadable or refused, and
     * under a rule other than "all" every mail read, which may be deleted in herp since.
     */
    private _inboxRead: { uidValidity?: string; uids: Set<number> };
    /** Message-IDs of inbox mails that came in under a rule: the Sent folder's next read looks for replies to them. */
    private readonly _replyLookups = new Set<string>();
    /** The keyword memory per folder. */
    private readonly _keywords = new Map<string, IKeywordMemory>();
    /** Mails stored without their tags (the vocabulary failed) per folder, for one UIDVALIDITY (see keywordSync). */
    private readonly _untagged = new Map<string, { uidValidity: string; uids: Set<number> }>();
    /** The vocabulary of the tags. */
    private readonly _tags: ITagVocabulary;

    constructor(private _mailbox: IMailbox, private readonly _deps: IWatcherDeps) {
        this._tags = _deps.tags ?? new MailTagVocabulary(_deps.source, _deps.log);
        this._sync = { ..._mailbox.sync };
        this._inboxRead = { uidValidity: this._sync.inboxUidValidity, uids: new Set(parseUidSet(this._sync.inboxRead, MAX_READ)) };
    }

    public get mailbox(): IMailbox {
        return this._mailbox;
    }

    /**
     * A new version of the mailbox record whose connection did not change (the sync state stays this
     * watcher's). A changed import rule reads the inbox now: its keyword pass reads the import window.
     */
    public update(mailbox: IMailbox): void {
        const ruleChanged = ruleOf(mailbox) !== ruleOf(this._mailbox);
        this._mailbox = mailbox;
        if (ruleChanged && this._running) void this._requestInbox();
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
                // A tag set or removed: the read after it runs the keyword pass.
                session.onFlagsChange?.(() => { void this._requestInbox(); });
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
                    // A mail that came in under a rule may have sent replies the Sent cursor passed.
                    if (this._replyLookups.size > 0) void this._runSent();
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

    /**
     * Reads the Sent folder over a short connection; never two at once. A call while it reads makes
     * it read once more afterwards: the mail or the reply lookup the call is about may be newer.
     */
    private _runSent(): Promise<void> {
        if (this._sentRun) {
            this._sentAgain = true;
            return this._sentRun;
        }
        this._sentRun = (async () => {
            do {
                this._sentAgain = false;
                await this._readSent();
            } while (this._sentAgain && this._running);
        })().finally(() => { this._sentRun = undefined; });
        return this._sentRun;
    }

    private async _readSent(): Promise<void> {
        let session: IImapSession | undefined;
        try {
            session = await this._deps.connect(this._mailbox);
            if (!this._running) return;
            // Asked every time: a folder the server renamed is found again.
            const folder = await session.findSentFolder() ?? this._sync.sentFolder;
            if (!folder) {
                // No Sent folder to look in.
                this._replyLookups.clear();
                return;
            }
            if (folder !== this._sync.sentFolder) this._sync = { ...this._sync, sentFolder: folder };
            await this._readFolder(session, folder, "out");
        } catch (e) {
            await this._fail("sent", `Reading the Sent folder failed: ${messageOf(e)}`);
        } finally {
            await session?.logout();
        }
    }

    /** Reads one folder's new mails into herp, brings the tags up to date and remembers where it stopped. */
    private async _readFolder(session: IImapSession, folder: string, direction: "in" | "out"): Promise<void> {
        const mailbox = this._mailbox;
        const inbox = direction === "in";
        const state: IFolderState = inbox
            ? { uidValidity: this._sync.inboxUidValidity, lastUid: this._sync.inboxLastUid }
            : { uidValidity: this._sync.sentUidValidity, lastUid: this._sync.sentLastUid };
        // One pass of the vocabulary for the read and the passes after it.
        const tags = this._tags.pass();
        // The rule's tag is a term: its terms are read first, to match by them too.
        if (mailbox.importRule === "keyword") await tags.load();
        // The vocabulary exists before any mail has a tag: the form offers its terms for the rule.
        await this._tags.ensure();
        await runInTenant(mailbox.tenant, async () => {
            const reached = await syncFolder(session.reader, folder, state, {
                initialDays: this._deps.options.initialDays,
                // The rule decides by the flags before the download; the Sent folder is decided on in store().
                admit: (_uid, flags) => !inbox || passesInbox(mailbox, flags, tags.isTermOf),
                store: async (uid, source: Readable, uidValidity, flags) => {
                    await this._store(mailbox, folder, direction, uid, source, uidValidity, flags, tags);
                },
                retryable: (uid) => this._retryable(session, folder, uid),
                progress: async (reached) => {
                    this._remember(inbox, reached);
                    if (++this._unsaved >= SAVE_EVERY) await this._save();
                },
                unreadable: (uid, error, uidValidity) => {
                    if (inbox) this._markRead(uidValidity, uid);
                    this._unreadable(mailbox, folder, uid, error);
                },
            });
            this._remember(inbox, reached);
            // The extra passes after the read: a failure fails only the pass, not the read.
            const replyError = inbox ? undefined : await this._extraPass(session, mailbox, `replies:${folder}`, `Looking for replies in "${folder}" failed`,
                () => this._lookUpReplies(session, mailbox, folder, tags));
            const keywordError = await this._extraPass(session, mailbox, `keywords:${folder}`, `Reading the tags of "${folder}" failed`,
                () => this._keywordPass(session, mailbox, folder, inbox, tags));
            this._sync = { ...this._sync, lastSyncAt: new Date(this._now()).toISOString(), lastError: keywordError ?? replyError };
            await this._save();
            this._deps.log.resolved(`${mailbox.hid}:${inbox ? "inbox" : "sent"}`);
        });
    }

    /**
     * Runs a pass after a folder read and says in the system log, once per cause, when it fails.
     * A dropped connection goes the way of a failed read; anything else only fails the pass.
     */
    private async _extraPass(session: IImapSession, mailbox: IMailbox, part: string, failed: string, pass: () => Promise<void>): Promise<string | undefined> {
        const subject = `${mailbox.hid}:${part}`;
        try {
            await pass();
        } catch (e) {
            if (!session.usable) throw e;
            const message = `${failed}: ${messageOf(e)}`;
            this._deps.log.error(subject, `Mailbox "${mailbox.key}": ${message}`);
            return message;
        }
        this._deps.log.resolved(subject);
        return undefined;
    }

    /**
     * Stores one mail read from a folder. An inbox mail a spam filter marked is left out. With a rule
     * other than "all" a sent mail that does not match it comes in only into a conversation herp has.
     * False: the mail was written without its tags (the vocabulary failed); it is noted in `untagged`.
     */
    private async _store(mailbox: IMailbox, folder: string, direction: "in" | "out", uid: number, source: Readable, uidValidity: string, flags: string[], tags: ITagResolver): Promise<boolean> {
        // A failed read goes back to the caller, which decides whether to try again.
        const mail = await parseMail(source);
        const inbox = direction === "in";
        if (inbox && mail.spamFlag) {
            this._markRead(uidValidity, uid);
            this._attempts.delete(`${folder}:${uid}`);
            return true;
        }
        let untagged = false;
        const options: IIngestOptions = {
            // Found only when the mail is written: a mail kept or skipped adds no terms.
            tagsOf: async () => {
                const keys = await tags.keysOf(flags);
                untagged = keys === undefined;
                return keys;
            },
            ...(!inbox && !matchesRule(mailbox, flags, tags.isTermOf) ? { onlyKnownConversation: true } : {}),
        };
        let outcome: IngestOutcome;
        try {
            outcome = await this._deps.ingest.ingest({ mailbox, folder, uidValidity, uid, direction }, mail, options);
        } catch (e) {
            const status = statusOf(e);
            if (status !== undefined && MAIL_SPECIFIC.has(status)) throw new Error(`herp refused mail ${uid} of "${folder}": ${messageOf(e)}`);
            throw new StoreError(`Storing mail ${uid} of "${folder}" failed: ${messageOf(e)}`);
        }
        this._attempts.delete(`${folder}:${uid}`);
        if (inbox && mailbox.importRule !== "all") {
            // Kept as read: deleted in herp later, it is not read again when it gets a tag.
            this._markRead(uidValidity, uid);
            if (outcome === "created" && mail.messageId && this._replyLookups.size < MAX_REPLY_LOOKUPS) this._replyLookups.add(mail.messageId);
        }
        if (untagged) this._noteUntagged(folder, uidValidity, uid);
        return !untagged;
    }

    /** The mails of a folder stored without their tags, for this UIDVALIDITY (another one starts empty). */
    private _untaggedOf(folder: string, uidValidity: string): Set<number> {
        let entry = this._untagged.get(folder);
        if (entry?.uidValidity !== uidValidity) {
            entry = { uidValidity, uids: new Set() };
            this._untagged.set(folder, entry);
        }
        return entry.uids;
    }

    /** Notes a mail stored without its tags; above MAX_UNTAGGED the oldest are dropped. */
    private _noteUntagged(folder: string, uidValidity: string, uid: number): void {
        const uids = this._untaggedOf(folder, uidValidity);
        uids.add(uid);
        if (uids.size <= MAX_UNTAGGED) return;
        const oldest = Math.min(...uids);
        uids.delete(oldest);
    }

    /** Notes an inbox mail as downloaded once (see _inboxRead); the oldest are dropped above MAX_READ. */
    private _markRead(uidValidity: string, uid: number): void {
        if (this._inboxRead.uidValidity !== uidValidity) this._inboxRead = { uidValidity, uids: new Set() };
        const { uids } = this._inboxRead;
        uids.add(uid);
        if (uids.size > MAX_READ + MAX_READ / 4) this._inboxRead = { uidValidity, uids: new Set([...uids].sort((first, second) => first - second).slice(-MAX_READ)) };
    }

    /** Whether an inbox mail was downloaded once. */
    private _wasRead(uidValidity: string, uid: number): boolean {
        return this._inboxRead.uidValidity === uidValidity && this._inboxRead.uids.has(uid);
    }

    /** Reads the sent replies to the inbox mails that came in under a rule since the last lookup (sentReplies). */
    private async _lookUpReplies(session: IImapSession, mailbox: IMailbox, folder: string, tags: ITagResolver): Promise<void> {
        const messageIds = [...this._replyLookups];
        if (messageIds.length === 0) return;
        this._replyLookups.clear();
        try {
            await importReplies(session.reader, folder, { uidValidity: this._sync.sentUidValidity, lastUid: this._sync.sentLastUid }, messageIds, {
                stored: (uids, uidValidity) => this._storedTags(mailbox, folder, uidValidity, uids),
                store: async (uid, source, uidValidity, flags) => {
                    try {
                        // One stored without its tags is noted in `untagged`: the keyword pass after this lookup brings them in.
                        await this._store(mailbox, folder, "out", uid, source, uidValidity, flags, tags);
                    } catch (e) {
                        source.destroy();
                        if (e instanceof StoreError || !session.usable) throw e;
                        this._unreadable(mailbox, folder, uid, e);
                    }
                },
            });
        } catch (e) {
            // Looked for again on the next read of the Sent folder.
            for (const messageId of messageIds) this._replyLookups.add(messageId);
            throw e;
        }
    }

    private _unreadable(mailbox: IMailbox, folder: string, uid: number, error: unknown): void {
        this._deps.log.error(`${mailbox.hid}:unreadable:${folder}:${uid}`, `Mailbox "${mailbox.key}": mail ${uid} of "${folder}" could not be read and was passed over: ${messageOf(error)}`);
    }

    /** Brings the tags of a folder's mails into herp and keeps the folder's MODSEQ (and the inbox's rule) for the next pass. */
    private async _keywordPass(session: IImapSession, mailbox: IMailbox, folder: string, inbox: boolean, tags: ITagResolver): Promise<void> {
        const uidValidity = inbox ? this._sync.inboxUidValidity : this._sync.sentUidValidity;
        if (uidValidity === undefined) return;
        const rule = ruleOf(mailbox);
        // The rule of the last pass is saved: a change is noticed also after a restart. A new rule may
        // let in mails the old one left out, so the window is read once, whatever the MODSEQ says.
        const ruleChanged = inbox && this._sync.inboxRule !== rule;
        let memory = this._keywords.get(folder);
        if (!memory || memory.uidValidity !== uidValidity || memory.rule !== rule) {
            memory = { uidValidity, rule, seen: new Map() };
            this._keywords.set(folder, memory);
        }
        // Under "all" the rule left no mail out (junk aside): a mail missing in herp was deleted there
        // and stays out. Only a change away from another rule reads the mails that rule left out.
        const lateImport = inbox && (mailbox.importRule !== "all" || (ruleChanged && this._sync.inboxRule !== undefined));
        const done = await keywordPass(session.reader, folder, {
            uidValidity,
            lastUid: inbox ? this._sync.inboxLastUid : this._sync.sentLastUid,
            modseq: inbox ? this._sync.inboxModseq : this._sync.sentModseq,
        }, {
            initialDays: this._deps.options.initialDays,
            full: ruleChanged,
            seen: memory.seen,
            untagged: this._untaggedOf(folder, uidValidity),
            stored: (uids, validity) => this._storedTags(mailbox, folder, validity, uids),
            retag: (hid, keys) => this._deps.source.updateMail(hid, { mailTags: keys }),
            // The tags the mail holds go along: a retired term it holds stays.
            tagsOf: (flags, held) => tags.keysOf(flags, held),
            ...(lateImport ? {
                lateImport: {
                    // A mail downloaded once is not read again: in herp, deleted there, or left out for good.
                    admit: (uid: number, flags: string[]) => !this._wasRead(uidValidity, uid) && passesInbox(mailbox, flags, tags.isTermOf),
                    store: async (uid: number, source: Readable, validity: string, flags: string[]) => {
                        try {
                            return await this._store(mailbox, folder, "in", uid, source, validity, flags, tags);
                        } catch (e) {
                            source.destroy();
                            // herp away or the connection gone: the next pass tries it again.
                            if (e instanceof StoreError || !session.usable) throw e;
                            this._markRead(validity, uid);
                            this._unreadable(mailbox, folder, uid, e);
                            return true;
                        }
                    },
                },
            } : {}),
        });
        this._sync = inbox ? { ...this._sync, inboxModseq: done.modseq, inboxRule: rule } : { ...this._sync, sentModseq: done.modseq };
    }

    /** The mails herp has of some UIDs of a folder, with their tags. */
    private async _storedTags(mailbox: IMailbox, folder: string, uidValidity: string, uids: number[]): Promise<Map<number, IStoredTags>> {
        const byKey = new Map(uids.map((uid) => [imapKeyOf(mailbox.hid, folder, uidValidity, uid), uid]));
        const found = new Map<number, IStoredTags>();
        for (const record of await this._deps.source.mailsByImapKeys([...byKey.keys()])) {
            const uid = record.imapKey === undefined ? undefined : byKey.get(record.imapKey);
            if (uid === undefined) continue;
            const tags = Array.isArray(record.values.mailTags) ? record.values.mailTags.filter((tag): tag is string => typeof tag === "string") : [];
            found.set(uid, { hid: record.hid, tags });
        }
        return found;
    }

    /** Where a folder's read stopped; a MODSEQ of another UIDVALIDITY is dropped with it. */
    private _remember(inbox: boolean, reached: IFolderState): void {
        if (inbox) {
            const inboxModseq = reached.uidValidity === this._sync.inboxUidValidity ? this._sync.inboxModseq : undefined;
            this._sync = { ...this._sync, inboxUidValidity: reached.uidValidity, inboxLastUid: reached.lastUid, inboxModseq };
            if (this._inboxRead.uidValidity !== reached.uidValidity) this._inboxRead = { uidValidity: reached.uidValidity, uids: new Set() };
        } else {
            const sentModseq = reached.uidValidity === this._sync.sentUidValidity ? this._sync.sentModseq : undefined;
            this._sync = { ...this._sync, sentUidValidity: reached.uidValidity, sentLastUid: reached.lastUid, sentModseq };
        }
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
            inboxModseq: current.inboxModseq ?? null,
            sentModseq: current.sentModseq ?? null,
            inboxRule: current.inboxRule ?? null,
            inboxRead: this._readSet(current.inboxUidValidity) ?? null,
            lastSyncAt: current.lastSyncAt ?? null,
            lastError: current.lastError ?? null,
        };
        await runInTenant(this._mailbox.tenant, () => this._deps.source.saveSync(this._mailbox, sync));
    }

    /** The inbox mails read once as a UID set, when there are any of this UIDVALIDITY. */
    private _readSet(uidValidity: string | undefined): string | undefined {
        if (uidValidity === undefined || this._inboxRead.uidValidity !== uidValidity || this._inboxRead.uids.size === 0) return undefined;
        return uidSet([...this._inboxRead.uids].sort((first, second) => first - second).slice(-MAX_READ));
    }

    /** A failure: into the sync state, and into the system log once per cause and part. */
    private async _fail(part: "connection" | "inbox" | "sent", message: string): Promise<void> {
        if (!this._running) return;
        this._sync = { ...this._sync, lastError: message };
        this._deps.log.error(`${this._mailbox.hid}:${part}`, `Mailbox "${this._mailbox.key}": ${message}`);
        await this._save().catch(() => undefined);
    }
}
