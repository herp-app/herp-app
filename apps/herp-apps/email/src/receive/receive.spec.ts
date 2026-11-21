import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IImapSession, ImapConnector } from "../imap/imapSession.js";
import type { IMailbox, IMailboxSync, IMailContentClient, IServerLogin } from "../mails/herpSource.js";
import type { IFolderReader } from "./folderSync.js";
import type { IEventSocket } from "./receiveService.js";
import type { ISystemLog } from "./systemLog.js";
import { HerpMailSource, readMailbox } from "../mails/herpSource.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { MailIngest } from "./ingest.js";
import { MailboxWatcher, connectionOf } from "./mailboxWatcher.js";
import { ReceiveService } from "./receiveService.js";
import { herpSystemLog } from "./systemLog.js";

/**
 * @file Specs of receiving mail against an in-memory herp, a fake IMAP server
 * and a fake event socket. The watcher of one mailbox reads the inbox on
 * connect into the mailbox's tenant and keeps where it stopped on the mailbox,
 * reads once more for new mail announced during a read, reads it again after
 * a pause when storing a mail failed, passes a mail herp or the server
 * refuses for good over after a few runs instead of blocking the mails after
 * it, records a dropped connection and tells the system log once per cause
 * before it reconnects after a growing pause, reads the Sent folder it finds
 * as mail that went out over a short connection (the inbox's is the lasting
 * one), and ends everything on stop(). The mailbox's import rule decides which
 * mails come in — junk never, by its keyword (without a download) or by its
 * spam header — a sent mail under a rule only when it matches or belongs to a
 * conversation herp has; the server's tags are stored with a mail as terms of
 * the vocabulary "mailTags" (a new one added, the vocabulary created when
 * missing, a retired one left out, no tags while it fails, they come later —
 * also for a mail read late or by the reply lookup), the vocabulary is created
 * before any mail came in, a retired term a mail holds stays on it, the
 * rule's tag is a term key, matched also by the term's label; a changed
 * tag the server pushes reaches herp as a normal update, and a mail tagged
 * later (or let in by a changed rule, at once and also after a restart) is
 * read inside the import window. A mail deleted in herp or left out as spam
 * is not downloaded again, also after a restart. A sent reply the Sent folder
 * passed before its inbox mail came in under a rule is read afterwards. A
 * CONDSTORE server is asked only for the changes since the saved MODSEQ, which
 * a renumbered folder drops; a failing keyword pass is logged once and mail
 * keeps coming in. The receive service starts one watcher per
 * receiving mailbox of every tenant, follows the mailbox records through their
 * content events (restart on a new connection, keep on anything else, stop on
 * Receive off or delete), reads the mailboxes again after a socket reconnect,
 * and answers "Fetch new mail" with a status per mailbox.
 */

const TENANT = "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e0f";
const ADDRESS = "verkauf@his-print.de";
const UIDVALIDITY = "1700000000";
const HOUR = 60 * 60_000;

/** The fields of a mailbox that reads its server. */
const IMAP = { mailboxImapHost: "imap.his", mailboxImapSecurity: "tls", mailboxUser: "verkauf", mailboxPassword: "geheim" };

type ReadOptions = { tenant?: string | null };

/** The Message-ID rawMail gives a mail of this subject. */
function messageIdOf(subject: string): string {
    return `<${subject.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@example.org>`;
}

/** A raw mail as the server hands it out; the Message-ID follows from the subject. */
async function rawMail(subject: string, from = "Max Muster <kunde@example.org>", to = ADDRESS, extra: { inReplyTo?: string; headers?: Record<string, string> } = {}): Promise<Buffer> {
    return new MailComposer({
        from,
        to,
        subject,
        date: new Date(),
        messageId: messageIdOf(subject),
        text: `Hallo, ${subject}`,
        ...extra,
    }).compile().build();
}

/** Whether a raw mail answers a Message-ID: it names it in In-Reply-To or References. */
function answers(raw: Buffer, messageId: string): boolean {
    const head = raw.toString("utf8").split(/\r?\n\r?\n/)[0] ?? "";
    // Folded lines joined, then the two headers looked at.
    return head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)
        .some((line) => /^(in-reply-to|references):/i.test(line) && line.includes(messageId));
}

/** Waits (on the real event loop) until `check` holds; gives up with `what` after a while. */
async function until(check: () => boolean, what: string, ms = 2_000): Promise<void> {
    const end = Date.now() + ms;
    while (!check()) {
        if (Date.now() > end) throw new Error(`Gave up waiting until ${what}`);
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
}

/** Lets whatever is still under way finish — or shows that nothing more happens. */
function settle(ms = 30): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** `settle` for a spec on fake timers: a few turns of the real event loop. */
async function turns(count = 10): Promise<void> {
    for (let turn = 0; turn < count; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** A promise the spec opens by hand. */
class Gate {
    public open: () => void = () => undefined;
    public readonly promise = new Promise<void>((resolve) => { this.open = resolve; });
}

/** The watcher's pauses: recorded, and ended by the spec (or at once with `auto`). */
class Sleeper {
    public readonly asked: number[] = [];
    public auto = false;
    private readonly _pending: Array<() => void> = [];

    public readonly sleep = (ms: number): Promise<void> => {
        this.asked.push(ms);
        if (this.auto) return Promise.resolve();
        return new Promise<void>((resolve) => { this._pending.push(resolve); });
    };

    public get waiting(): number {
        return this._pending.length;
    }

    public next(): void {
        this._pending.shift()?.();
    }
}

interface IServerMail {
    uid: number;
    date: Date;
    raw: Buffer;
    /** The server refuses to hand this mail out (a corrupt item); the connection stays usable. */
    refusal?: Error;
    flags: string[];
    /** The MODSEQ of its last change. */
    modseq: number;
}

interface IServerFolder {
    uidValidity: string;
    mails: IServerMail[];
    highestModseq: number;
}

/** The IMAP server of every mailbox of a spec, by address, and every connection opened to it. */
class FakeImap {
    public readonly sessions: FakeSession[] = [];
    /** Connects to refuse, in order, each with its error. */
    public readonly refusals: Error[] = [];
    /** What the server names as the Sent folder, by mailbox address. */
    public readonly sentFolders = new Map<string, string>();
    /** Holds every connect while set. */
    public connectGate?: Gate;
    /** Holds the connects of the lasting (inbox) connection while set. */
    public lastingGate?: Gate;
    /** Holds every download while set. */
    public downloadGate?: Gate;
    /** The next download breaks off halfway: the connection drops under it. */
    public cutNextDownload = false;
    public attempts = 0;
    public downloads = 0;
    /** The server has CONDSTORE: a folder tells its highest MODSEQ and answers CHANGEDSINCE. */
    public condstore = false;
    /** The MODSEQs CHANGEDSINCE was asked with, and the UIDs whose flags were read, in order. */
    public readonly changedSinceCalls: string[] = [];
    public readonly flagReads: number[][] = [];
    private readonly _folders = new Map<string, IServerFolder>();

    public readonly connect: ImapConnector = async (mailbox, lasting) => {
        this.attempts++;
        await this.connectGate?.promise;
        if (lasting) await this.lastingGate?.promise;
        const refusal = this.refusals.shift();
        if (refusal) throw refusal;
        const session = new FakeSession(this, mailbox, lasting);
        this.sessions.push(session);
        return session;
    };

    public folder(address: string, path: string): IServerFolder {
        const key = `${address}/${path}`;
        let folder = this._folders.get(key);
        if (!folder) {
            folder = { uidValidity: UIDVALIDITY, mails: [], highestModseq: 1 };
            this._folders.set(key, folder);
        }
        return folder;
    }

    /** A mail arrives in a folder, with flags, and received on a day of the past if the spec says so. */
    public deliver(address: string, path: string, raw: Buffer, extra: { flags?: string[]; date?: Date } = {}): IServerMail {
        const folder = this.folder(address, path);
        const mail: IServerMail = { uid: Math.max(0, ...folder.mails.map((entry) => entry.uid)) + 1, date: extra.date ?? new Date(), raw, flags: extra.flags ?? [], modseq: ++folder.highestModseq };
        folder.mails.push(mail);
        return mail;
    }

    /** Someone sets the flags of a mail (a tag added or removed in a mail client). */
    public flag(address: string, path: string, uid: number, ...flags: string[]): void {
        const folder = this.folder(address, path);
        const mail = folder.mails.find((entry) => entry.uid === uid);
        if (!mail) throw new Error(`No mail ${uid} in ${path}`);
        mail.flags = flags;
        mail.modseq = ++folder.highestModseq;
    }

    /** The open inbox connection of a mailbox: the one listening for new mail. */
    public listening(mailbox: string): FakeSession | undefined {
        return this.sessions.filter((session) => session.mailbox.hid === mailbox && session.listening && session.usable).pop();
    }
}

/** One connection: reads the server's folders until it is dropped or logged out. */
class FakeSession implements IImapSession {
    public usable = true;
    public loggedOut = false;
    public findSentCalls = 0;
    /** The folders this connection opened, in order. */
    public readonly opened: string[] = [];
    public readonly closed: Promise<Error | undefined>;
    public readonly reader: IFolderReader;
    private readonly _listeners: Array<() => void> = [];
    private readonly _flagListeners: Array<() => void> = [];
    private _close: (reason: Error | undefined) => void = () => undefined;

    /** `lasting` as the watcher asked for it: its IDLE connection, not a short read (imapflow's default). */
    constructor(private readonly _imap: FakeImap, public readonly mailbox: IMailbox, public readonly lasting = false) {
        this.closed = new Promise((resolve) => { this._close = resolve; });
        let selected: IServerFolder | undefined;
        const folder = (): IServerFolder => {
            this._alive();
            if (!selected) throw new Error("No folder selected");
            return selected;
        };
        this.reader = {
            open: async (path) => {
                this._alive();
                this.opened.push(path);
                selected = _imap.folder(mailbox.address, path);
                return {
                    uidValidity: selected.uidValidity,
                    uidNext: Math.max(0, ...selected.mails.map((mail) => mail.uid)) + 1,
                    ...(_imap.condstore ? { highestModseq: String(selected.highestModseq) } : {}),
                    release: () => undefined,
                };
            },
            uidsAfter: async (lastUid) => folder().mails.filter((mail) => mail.uid > lastUid).map((mail) => mail.uid),
            uidsSince: async (since) => folder().mails.filter((mail) => mail.date >= since).map((mail) => mail.uid),
            source: async (uid) => {
                const mail = folder().mails.find((entry) => entry.uid === uid);
                _imap.downloads++;
                await _imap.downloadGate?.promise;
                if (!mail) return undefined;
                if (mail.refusal) throw mail.refusal;
                if (_imap.cutNextDownload) {
                    _imap.cutNextDownload = false;
                    return this._cutOff(mail.raw);
                }
                return Readable.from([mail.raw]);
            },
            uidOfMessageId: async () => undefined,
            uidsAnswering: async (messageId) => folder().mails.filter((mail) => answers(mail.raw, messageId)).map((mail) => mail.uid),
            flagsOf: async (uids) => {
                _imap.flagReads.push(uids);
                return folder().mails.filter((mail) => uids.includes(mail.uid)).map((mail) => ({ uid: mail.uid, flags: [...mail.flags], date: mail.date }));
            },
            changedSince: async (modseq) => {
                if (!_imap.condstore) throw new Error("No CONDSTORE");
                _imap.changedSinceCalls.push(modseq);
                return folder().mails.filter((mail) => mail.modseq > Number(modseq)).map((mail) => ({ uid: mail.uid, flags: [...mail.flags], date: mail.date }));
            },
        };
    }

    public get listening(): boolean {
        return this._listeners.length > 0;
    }

    public async findSentFolder(): Promise<string | undefined> {
        this._alive();
        this.findSentCalls++;
        return this._imap.sentFolders.get(this.mailbox.address);
    }

    public onNewMail(listener: () => void): void {
        this._listeners.push(listener);
    }

    public onFlagsChange(listener: () => void): void {
        this._flagListeners.push(listener);
    }

    /** The server tells of changed flags (IDLE). */
    public flagsChanged(): void {
        for (const listener of this._flagListeners) listener();
    }

    /** The server tells of new mail (IDLE). */
    public announce(): void {
        for (const listener of this._listeners) listener();
    }

    /** The server drops the connection. */
    public drop(reason: Error): void {
        if (!this.usable) return;
        this.usable = false;
        this._close(reason);
    }

    public async logout(): Promise<void> {
        this.loggedOut = true;
        this.usable = false;
        this._close(undefined);
    }

    private _alive(): void {
        if (!this.usable) throw new Error("Connection not available");
    }

    /** A download the dropped connection breaks off halfway. */
    private _cutOff(raw: Buffer): Readable {
        const stream = new Readable({ read: () => undefined });
        stream.push(raw.subarray(0, Math.floor(raw.length / 2)));
        setImmediate(() => {
            const reason = new Error("Connection reset");
            this.drop(reason);
            stream.destroy(reason);
        });
        return stream;
    }
}

/** A content event of a mailbox record, as the socket delivers it. */
interface IContentEvent {
    action?: unknown;
    payload?: { content?: unknown; data?: unknown };
}

/** herp's `/events` socket, driven by the spec. */
class FakeSocket implements IEventSocket {
    public disconnected = false;
    private readonly _listeners: Array<{ event: "log" | "connect"; listener: (entry: IContentEvent) => void }> = [];

    public on(event: "log" | "connect", listener: (entry: IContentEvent) => void): this {
        this._listeners.push({ event, listener });
        return this;
    }

    public disconnect(): void {
        this.disconnected = true;
    }

    /** herp wrote a mailbox record. */
    public log(action: "create" | "update" | "delete", hid: string, tenant: string): void {
        this._emit("log", { action, payload: { content: hid, data: { tenant, actor: "Content__system__users.6adbdd2b3c4f5a6b7c8d9e10" } } });
    }

    /** The socket (re)connected. */
    public connect(): void {
        this._emit("connect", {});
    }

    private _emit(event: "log" | "connect", entry: IContentEvent): void {
        for (const entryListener of this._listeners) {
            if (entryListener.event === event) entryListener.listener(entry);
        }
    }
}

/** Records what the watcher reports and passes it through herp's real once-per-cause log. */
class RecordingLog implements ISystemLog {
    public readonly calls: Array<{ op: "error" | "resolved"; subject: string; message?: string }> = [];
    /** The entries that reached herp's system log. */
    public readonly posted: string[] = [];
    private readonly _log = herpSystemLog({
        post: async <T>(_path: string, content: unknown): Promise<{ data: T }> => {
            this.posted.push(String((content as { message?: unknown }).message));
            return { data: content as T };
        },
    });

    public error(subject: string, message: string): void {
        this.calls.push({ op: "error", subject, message });
        this._log.error(subject, message);
    }

    public resolved(subject: string): void {
        this.calls.push({ op: "resolved", subject });
        this._log.resolved(subject);
    }

    public errors(subject: string): string[] {
        return this.calls.filter((call) => call.op === "error" && call.subject === subject).map((call) => call.message ?? "");
    }
}

/** The herp source, counting the reads the service makes. */
class CountingSource extends HerpMailSource {
    public tenantReads = 0;
    public mailboxReads = 0;

    public override async tenants(): Promise<string[]> {
        this.tenantReads++;
        return super.tenants();
    }

    public override async mailboxByHid(hid: string, tenant?: string | null): Promise<IMailbox | undefined> {
        this.mailboxReads++;
        return super.mailboxByHid(hid, tenant);
    }
}

/**
 * herp's content client with its creates held while `hold` is set — herp taking its time to store —
 * and answered with the error `refuse` names for a create (herp away, or refusing that one mail).
 */
function slowCreates(herp: FakeHerp) {
    const state: { hold?: Gate; held: number; refuse?: (entity: string, content: Record<string, unknown>) => Error | undefined; failTagLookups?: Error } = { held: 0 };
    const client: IMailContentClient = {
        ...herp.content,
        // The keyword pass looks mails up by their IMAP keys ($in); the store asks for one key ($eq).
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: ReadOptions): Promise<IListResponse<T>> => {
            if (state.failTagLookups && params?.filter?.includes('"mailImapKey":{"$in"')) throw state.failTagLookups;
            return herp.content.listRaw<T>(bundle, entity, params, options);
        },
        createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ReadOptions): Promise<T> => {
            if (state.hold) {
                state.held++;
                await state.hold.promise;
            }
            const refusal = state.refuse?.(entity, content as Record<string, unknown>);
            if (refusal) throw refusal;
            return herp.content.createRaw<T>(bundle, entity, content, options);
        },
    };
    return { client, state };
}

/** A watcher is settled in: listening on the inbox, the inbox read once, the Sent folder looked for. */
function settledIn(herp: FakeHerp, imap: FakeImap, hid: string): boolean {
    const record = herp.get(hid);
    return imap.listening(hid) !== undefined
        && record !== undefined && readMailbox(record).sync.lastSyncAt !== undefined
        && imap.sessions.some((session) => session.mailbox.hid === hid && session.findSentCalls > 0 && session.loggedOut);
}

/** Watchers and services of the running spec, stopped after it so no connection or timer outlives it. */
const running: Array<{ stop(): Promise<void> }> = [];

beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
    await Promise.all(running.splice(0).map((entry) => entry.stop()));
    jest.restoreAllMocks();
});

function watcherSetup(options: { sync?: IMailboxSync; sentIntervalMs?: number; values?: Record<string, unknown> } = {}) {
    const herp = new FakeHerp();
    const hid = herp.add("mailbox", {
        mailboxKey: "sales", mailboxAddress: ADDRESS, mailboxActive: true, mailboxReceive: true, ...IMAP, mailboxSync: options.sync ?? {}, ...options.values,
    }, TENANT);
    const imap = new FakeImap();
    const log = new RecordingLog();
    const sleeper = new Sleeper();
    const creates = slowCreates(herp);
    const source = new HerpMailSource(creates.client, herp.rest);
    const mailbox: IMailbox = { ...readMailbox(herp.get(hid) ?? { _hid: hid }), tenant: TENANT };
    // A clock the test moves: a connection counts as working once it held a minute.
    const clock = { now: Date.parse("2026-10-28T08:00:00.000Z") };
    const deps = {
        source,
        ingest: new MailIngest(source),
        connect: imap.connect,
        log,
        options: { initialDays: 30, sentIntervalMs: options.sentIntervalMs ?? HOUR, sleep: sleeper.sleep, now: () => clock.now },
    };
    const watcher = new MailboxWatcher(mailbox, deps);
    running.push(watcher);
    /** A new watcher of the record as herp holds it now — the app started again; `values` changed on the record first. */
    const restart = async (old: MailboxWatcher, values: Record<string, unknown> = {}): Promise<MailboxWatcher> => {
        await old.stop();
        const record = herp.records.get(hid);
        if (record) record.values = { ...record.values, ...values };
        const next = new MailboxWatcher({ ...readMailbox(herp.get(hid) ?? { _hid: hid }), tenant: TENANT }, deps);
        running.push(next);
        return next;
    };
    const sync = (): IMailboxSync => readMailbox(herp.get(hid) ?? { _hid: hid }).sync;
    // Only the live mails: one deleted in herp is left out, as herp's lists leave it out.
    const subjects = (): unknown[] => herp.all("mail", TENANT).filter((mail) => mail.deleted !== true).map((mail) => mail.mailSubject);
    const settled = () => until(() => settledIn(herp, imap, hid), "the watcher has settled in");
    /** Resolves after the next write of the sync state: a read of a folder is done. */
    const nextSave = () => {
        const saves = herp.writes.filter((write) => write.hid === hid).length;
        return until(() => herp.writes.filter((write) => write.hid === hid).length > saves, "the sync state is saved");
    };
    return { herp, hid, imap, log, sleeper, clock, creates: creates.state, watcher, sync, subjects, settled, restart, nextSave };
}

describe("connectionOf", () => {

    const login: IServerLogin = { host: "imap.his", port: 993, security: "tls", user: "verkauf", password: "geheim" };
    const mailbox: IMailbox = {
        hid: "Content__email__mailbox.6adbdd2b3c4f5a6b7c8d9e11", key: "sales", address: ADDRESS, active: true, saveToSent: true,
        imap: login, receive: true, importRule: "all", sync: {}, tenant: TENANT,
    };

    it("changes with what the connection reads: the address, every part of the IMAP login and the tenant", () => {
        const changed: IMailbox[] = [
            { ...mailbox, address: "info@his-print.de" },
            { ...mailbox, imap: { ...login, host: "imap2.his" } },
            { ...mailbox, imap: { ...login, port: 143 } },
            { ...mailbox, imap: { ...login, security: "starttls" } },
            { ...mailbox, imap: { ...login, user: "info" } },
            { ...mailbox, imap: { ...login, password: "neu" } },
            { ...mailbox, tenant: "Content__system__tenants.6adbdd2b3c4f5a6b7c8d9e12" },
        ];

        for (const other of changed) expect(connectionOf(other)).not.toBe(connectionOf(mailbox));
    });

    it("stays the same for the rest of the record: key, sender, send account, import rule and the sync state", () => {
        const renamed: IMailbox = {
            ...mailbox, key: "verkauf", senderName: "HIS Verkauf", sendAccount: "Content__email__sendAccount.6adbdd2b3c4f5a6b7c8d9e13", saveToSent: false,
            importRule: "keyword", importTag: "herp",
            sync: { inboxUidValidity: UIDVALIDITY, inboxLastUid: 42, lastSyncAt: "2026-10-28T08:00:00.000Z" },
        };

        expect(connectionOf(renamed)).toBe(connectionOf(mailbox));
    });
});

describe("MailboxWatcher", () => {

    it("reads the inbox on connect into herp, in the mailbox's tenant, and saves where it stopped on the mailbox", async () => {
        const { herp, hid, imap, watcher, sync, subjects } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"));
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Plakat"));

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");

        expect(subjects()).toEqual(["Anfrage Flyer", "Anfrage Plakat"]);
        expect(herp.all("mail", TENANT)).toEqual([
            expect.objectContaining({ mailDirection: "in", mailImapFolder: "INBOX", mailImapUid: 1, mailMailbox: hid, mailAssignment: "open" }),
            expect.objectContaining({ mailDirection: "in", mailImapFolder: "INBOX", mailImapUid: 2, mailMailbox: hid, mailAssignment: "open" }),
        ]);
        // Nothing lands in the default tenant: reads, creates and the sync write all go to the mailbox's.
        expect(herp.all("mail")).toEqual([]);
        expect(herp.writes.filter((write) => write.tenant !== TENANT)).toEqual([]);
        // Every entry named, the empty ones as null — the core empties them instead of keeping old values.
        expect(herp.get(hid)?.mailboxSync).toEqual({
            inboxUidValidity: UIDVALIDITY, inboxLastUid: 2, lastSyncAt: expect.any(String),
            sentFolder: null, sentUidValidity: null, sentLastUid: null, inboxModseq: null, sentModseq: null, lastError: null,
            // The rule the tags were read under; no mail read under "all" needs keeping.
            inboxRule: "all:", inboxRead: null,
        });
        const lastSyncAt = sync().lastSyncAt ?? "";
        expect(new Date(lastSyncAt).toISOString()).toBe(lastSyncAt);
        expect(watcher.status()).toMatchObject({ mailbox: hid, key: "sales", address: ADDRESS, connected: true, inboxLastUid: 2 });
    });

    it("reads a mail the server announces while it listens, at once", async () => {
        const { hid, imap, watcher, sync, subjects, settled } = watcherSetup();
        watcher.start();
        await settled();

        imap.deliver(ADDRESS, "INBOX", await rawMail("Nachtrag Druckdaten"));
        imap.listening(hid)?.announce();
        await until(() => sync().inboxLastUid === 1, "the announced mail is read");

        expect(subjects()).toEqual(["Nachtrag Druckdaten"]);
    });

    it("reads exactly once more when new mail is announced during a read, however often it is announced", async () => {
        const { hid, imap, watcher, sync, subjects } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Erste Mail"));
        const second = await rawMail("Zweite Mail");
        const gate = new Gate();
        imap.downloadGate = gate;

        watcher.start();
        await until(() => imap.downloads === 1, "the first download is under way");
        const session = imap.listening(hid);
        imap.deliver(ADDRESS, "INBOX", second);
        session?.announce();
        session?.announce();
        session?.announce();
        gate.open();
        await until(() => sync().inboxLastUid === 2, "both mails are read");
        await settle();

        expect(subjects()).toEqual(["Erste Mail", "Zweite Mail"]);
        // Two reads, each followed by its keyword pass, which opens the folder too.
        expect(session?.opened.filter((folder) => folder === "INBOX")).toHaveLength(4);
    });

    it("records a dropped connection as the last error, tells the system log once per cause and reconnects after a growing pause", async () => {
        const { hid, imap, log, sleeper, clock, watcher, sync, subjects, settled } = watcherSetup();
        watcher.start();
        await settled();
        const refused = "connect ECONNREFUSED 10.0.0.5:993";
        imap.refusals.push(new Error(refused), new Error(refused));

        imap.listening(hid)?.drop(new Error("Connection reset"));
        await until(() => sleeper.waiting === 1, "the watcher pauses");

        expect(sync().lastError).toBe("The connection to imap.his failed: Connection reset");
        expect(watcher.status()).toMatchObject({ connected: false, lastError: "The connection to imap.his failed: Connection reset" });

        // Mail that comes in during the outage is read once the connection is back.
        imap.deliver(ADDRESS, "INBOX", await rawMail("Während der Störung"));
        sleeper.next();
        await until(() => sleeper.waiting === 1 && imap.refusals.length === 1, "the first reconnect is refused");
        expect(sync().lastError).toBe(`The connection to imap.his failed: ${refused}`);
        sleeper.next();
        await until(() => sleeper.waiting === 1 && imap.refusals.length === 0, "the second reconnect is refused");
        sleeper.next();
        await until(() => imap.listening(hid) !== undefined && sync().lastError === undefined, "the watcher is back");

        expect(sleeper.asked).toEqual([2_000, 5_000, 15_000]);
        expect(subjects()).toEqual(["Während der Störung"]);
        expect(watcher.status()).toMatchObject({ connected: true, lastError: undefined });
        expect(log.errors(`${hid}:connection`)).toHaveLength(3);
        // The same cause twice in a row is told once.
        expect(log.posted).toEqual([
            "Mailbox \"sales\": The connection to imap.his failed: Connection reset",
            `Mailbox "sales": The connection to imap.his failed: ${refused}`,
        ]);
        // A connection is only taken as recovered once it held a minute.
        expect(log.calls).not.toContainEqual({ op: "resolved", subject: `${hid}:connection` });
        clock.now += 61_000;

        // The recovery cleared the cause: the same failure later is told again, and the pause starts short again.
        imap.listening(hid)?.drop(new Error("Connection reset"));
        await until(() => sleeper.waiting === 1, "the watcher pauses again");
        expect(log.calls).toContainEqual({ op: "resolved", subject: `${hid}:connection` });
        expect(log.posted).toHaveLength(3);
        expect(sleeper.asked).toEqual([2_000, 5_000, 15_000, 2_000]);
    });

    it("reads a mail again after the reconnect when the dropped connection cut its download off, instead of passing it over", async () => {
        const { hid, imap, log, sleeper, watcher, subjects, settled } = watcherSetup();
        watcher.start();
        await settled();
        const first = imap.listening(hid);

        imap.cutNextDownload = true;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Druckdaten Flyer"));
        first?.announce();
        await until(() => sleeper.waiting === 1, "the watcher pauses after the drop");
        await settle();
        sleeper.next();
        await until(() => imap.listening(hid) !== undefined, "the watcher is back");
        await settle();

        expect(subjects()).toEqual(["Druckdaten Flyer"]);
        expect(log.calls.filter((call) => call.subject.includes(":unreadable:"))).toEqual([]);
    });

    it("reads the inbox over the new connection even while a read over the dropped one is still storing", async () => {
        const { hid, imap, sleeper, creates, watcher, subjects, settled } = watcherSetup();
        watcher.start();
        await settled();
        const first = imap.listening(hid);

        const gate = new Gate();
        creates.hold = gate;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Langsam gespeichert"));
        first?.announce();
        await until(() => creates.held === 1, "herp holds the first create");
        first?.drop(new Error("Connection reset"));
        await until(() => sleeper.waiting === 1, "the watcher pauses");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Während der Störung"));
        sleeper.next();
        await until(() => imap.listening(hid) !== undefined, "the watcher is back");
        gate.open();
        await until(() => subjects().length >= 1, "the held mail is stored");
        await settle();

        expect(subjects()).toEqual(["Langsam gespeichert", "Während der Störung"]);
    });

    it("finds the Sent folder over a connection of its own, reads it as mail that went out and keeps its path in the sync state", async () => {
        const { herp, hid, imap, watcher, sync } = watcherSetup();
        const sentFolder = "Gesendete Elemente";
        imap.sentFolders.set(ADDRESS, sentFolder);
        imap.deliver(ADDRESS, sentFolder, await rawMail("Angebot A-1", `HIS Verkauf <${ADDRESS}>`, "kunde@example.org"));

        watcher.start();
        await until(() => sync().sentLastUid === 1, "the Sent folder is read");

        expect(herp.all("mail", TENANT)).toEqual([expect.objectContaining({
            mailSubject: "Angebot A-1", mailDirection: "out", mailImapFolder: sentFolder, mailStatus: "sent", mailAssignment: "none", mailMailbox: hid,
        })]);
        expect(sync()).toMatchObject({ sentFolder, sentUidValidity: UIDVALIDITY, sentLastUid: 1 });
        const sentSessions = imap.sessions.filter((session) => session.opened.includes(sentFolder));
        expect(sentSessions).toHaveLength(1);
        // Read, then its keyword pass.
        expect(sentSessions[0]?.opened).toEqual([sentFolder, sentFolder]);
        expect(sentSessions[0]?.listening).toBe(false);
        expect(sentSessions[0]?.loggedOut).toBe(true);

        // The next read goes to the kept folder without asking the server again.
        imap.deliver(ADDRESS, sentFolder, await rawMail("Angebot A-2", `HIS Verkauf <${ADDRESS}>`, "kunde@example.org"));
        await watcher.syncNow();

        expect(herp.all("mail", TENANT).map((mail) => mail.mailSubject)).toEqual(["Angebot A-1", "Angebot A-2"]);
        // Asked on every run, so a folder the server renamed is found again.
        expect(imap.sessions.reduce((sum, session) => sum + session.findSentCalls, 0)).toBe(2);
        expect(watcher.status()).toMatchObject({ sentFolder, sentLastUid: 2 });
        expect(imap.sessions.filter((session) => session.opened.includes(sentFolder)).every((session) => session.loggedOut)).toBe(true);
    });

    it("opens the inbox connection as a lasting one and the Sent folder's connection as a short one", async () => {
        const { hid, imap, watcher, settled } = watcherSetup();
        watcher.start();
        await settled();

        expect(imap.listening(hid)?.lasting).toBe(true);
        const sentSessions = imap.sessions.filter((session) => session.findSentCalls > 0);
        expect(sentSessions).toHaveLength(1);
        expect(sentSessions[0]?.lasting).toBe(false);
        expect(sentSessions[0]?.opened).not.toContain("INBOX");
    });

    it("reads the inbox again after a pause when storing a mail failed while herp was away, without new mail arriving", async () => {
        const { hid, imap, log, creates, watcher, sync, subjects, settled } = watcherSetup();
        watcher.start();
        await settled();
        const session = imap.listening(hid);
        const raw = await rawMail("Während des Neustarts");
        // Only the pause before the next try runs on a fake clock: streams, the mail parser and `until` keep the real event loop.
        jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate", "clearImmediate", "Date"] });
        try {
            creates.refuse = () => Object.assign(new Error("Request failed with status code 503"), { response: { status: 503 } });
            imap.deliver(ADDRESS, "INBOX", raw);
            session?.announce();
            await until(() => sync().lastError !== undefined, "the failed read is recorded");

            expect(subjects()).toEqual([]);
            expect(sync().lastError).toBe("Reading the inbox failed: Storing mail 1 of \"INBOX\" failed: Request failed with status code 503");
            expect(log.errors(`${hid}:inbox`)).toHaveLength(1);

            // herp is back; no mail arrives and the server announces nothing.
            creates.refuse = undefined;
            const reads = session?.opened.length;
            jest.advanceTimersByTime(29_999);
            await turns();
            expect(session?.opened.length).toBe(reads);
            expect(subjects()).toEqual([]);

            jest.advanceTimersByTime(1);
            await until(() => sync().inboxLastUid === 1 && sync().lastError === undefined, "the mail is read again");

            expect(subjects()).toEqual(["Während des Neustarts"]);
            expect(log.calls).toContainEqual({ op: "resolved", subject: `${hid}:inbox` });
            expect(log.calls.filter((call) => call.subject.includes(":unreadable:"))).toEqual([]);
        } finally {
            jest.useRealTimers();
        }
    });

    it("passes a mail herp refuses for good (431) over within three runs, names it in the system log and stores the mails after it", async () => {
        const { hid, imap, log, creates, watcher, sync, subjects } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Riesige Kopfzeilen"));
        imap.deliver(ADDRESS, "INBOX", await rawMail("Danach gekommen"));
        let offered = 0;
        creates.refuse = (entity, content) => {
            if (entity !== "mail" || content.mailSubject !== "Riesige Kopfzeilen") return undefined;
            offered++;
            return Object.assign(new Error("Request failed with status code 431"), { response: { status: 431 } });
        };
        const runs = (): number => log.calls.filter((call) => call.subject === `${hid}:inbox`).length;

        watcher.start();
        await until(() => runs() === 1, "the first read ends");
        // The next runs come with an announcement each, not after the pause a failed read waits.
        imap.listening(hid)?.announce();
        await until(() => runs() === 2, "the second read ends");
        imap.listening(hid)?.announce();
        await until(() => runs() === 3, "the third read ends");

        expect(subjects()).toEqual(["Danach gekommen"]);
        expect(offered).toBeGreaterThanOrEqual(1);
        expect(offered).toBeLessThanOrEqual(3);
        expect(sync()).toMatchObject({ inboxLastUid: 2, lastError: undefined });
        const passedOver = "Mailbox \"sales\": mail 1 of \"INBOX\" could not be read and was passed over: herp refused mail 1 of \"INBOX\": Request failed with status code 431";
        expect(log.errors(`${hid}:unreadable:INBOX:1`)).toEqual([passedOver]);
        expect(log.posted).toContain(passedOver);

        // Passed over for good: the next read does not offer it to herp again.
        const offeredBefore = offered;
        imap.listening(hid)?.announce();
        await until(() => runs() === 4, "the fourth read ends");
        expect(offered).toBe(offeredBefore);
    });

    it("tries a mail whose download the server refuses on three runs while the connection stays usable, then passes it over and reads the mails after it", async () => {
        const { hid, imap, log, watcher, sync, subjects } = watcherSetup();
        const broken = imap.deliver(ADDRESS, "INBOX", await rawMail("Beschädigt"));
        broken.refusal = new Error("Command failed: UID FETCH 1 NO [SERVERBUG] Internal error");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Danach gekommen"));
        const runs = (): number => log.calls.filter((call) => call.subject === `${hid}:inbox`).length;

        watcher.start();
        await until(() => runs() === 1, "the first read ends");
        const session = imap.listening(hid);

        expect(subjects()).toEqual([]);
        expect(sync().lastError).toBe("Reading the inbox failed: Fetching mail 1 of \"INBOX\" failed: Command failed: UID FETCH 1 NO [SERVERBUG] Internal error");

        session?.announce();
        await until(() => runs() === 2, "the second read ends");
        expect(subjects()).toEqual([]);
        session?.announce();
        await until(() => runs() === 3, "the third read ends");

        expect(subjects()).toEqual(["Danach gekommen"]);
        expect(sync()).toMatchObject({ inboxLastUid: 2, lastError: undefined });
        expect(log.errors(`${hid}:unreadable:INBOX:1`)).toEqual([
            "Mailbox \"sales\": mail 1 of \"INBOX\" could not be read and was passed over: Command failed: UID FETCH 1 NO [SERVERBUG] Internal error",
        ]);
        // Three tries of the broken mail and one of the next, all over the one connection the refusals left standing.
        expect(imap.downloads).toBe(4);
        expect(imap.listening(hid)).toBe(session);
        // Three reads; only the one that got through is followed by a keyword pass.
        expect(session?.opened.filter((folder) => folder === "INBOX")).toHaveLength(4);

        // Passed over for good: the next read does not fetch it again, nor does its keyword pass.
        session?.announce();
        await until(() => runs() === 4, "the fourth read ends");
        expect(imap.downloads).toBe(4);
    });

    it("stop() logs the inbox connection out and ends the Sent interval: nothing connects or writes afterwards", async () => {
        const { herp, hid, imap, watcher } = watcherSetup({ sentIntervalMs: 5 });
        watcher.start();
        await until(() => imap.listening(hid) !== undefined && imap.sessions.filter((session) => session.findSentCalls > 0).length >= 2, "the watcher listens and the Sent folder was looked for twice");

        await watcher.stop();
        const connects = imap.attempts;
        const writes = herp.writes.length;
        await settle(50);

        expect(imap.sessions.every((session) => session.loggedOut)).toBe(true);
        expect(imap.attempts).toBe(connects);
        expect(herp.writes).toHaveLength(writes);
        expect(watcher.status().connected).toBe(false);
    });

    it("stop() during a reconnect pause does not reconnect, however late the pause would have ended", async () => {
        const { hid, imap, sleeper, watcher, settled } = watcherSetup();
        watcher.start();
        await settled();
        imap.listening(hid)?.drop(new Error("Connection reset"));
        await until(() => sleeper.waiting === 1, "the watcher pauses");
        const connects = imap.attempts;

        await watcher.stop();
        sleeper.next();
        await settle();

        expect(imap.attempts).toBe(connects);
        expect(imap.listening(hid)).toBeUndefined();
    });

    it("stop() while connecting logs the new connection out as soon as it is there", async () => {
        const { hid, imap, watcher } = watcherSetup();
        const gate = new Gate();
        imap.connectGate = gate;
        watcher.start();
        await until(() => imap.attempts >= 1, "the watcher connects");

        const stopping = watcher.stop();
        gate.open();
        await stopping;
        await settle();

        expect(imap.sessions.length).toBeGreaterThan(0);
        expect(imap.sessions.every((session) => session.loggedOut)).toBe(true);
        expect(imap.listening(hid)).toBeUndefined();
        expect(imap.sessions.some((session) => session.opened.includes("INBOX"))).toBe(false);
    });
});

function serviceSetup() {
    const herp = new FakeHerp();
    const tenantA = herp.add("tenants", { tenantName: "Druckerei A" }, undefined, "system");
    const tenantB = herp.add("tenants", { tenantName: "Druckerei B" }, undefined, "system");
    const imap = new FakeImap();
    const socket = new FakeSocket();
    const source = new CountingSource(herp.content, herp.rest);
    const service = new ReceiveService({
        source,
        ingest: new MailIngest(source),
        connect: imap.connect,
        log: new RecordingLog(),
        options: { initialDays: 30, sentIntervalMs: HOUR, sleep: new Sleeper().sleep },
        events: () => socket,
    });
    running.push(service);
    const mailbox = (tenant: string, key: string, values: Record<string, unknown> = {}): string => herp.add("mailbox", {
        mailboxKey: key, mailboxAddress: `${key}@his-print.de`, mailboxActive: true, mailboxReceive: true, ...IMAP, ...values,
    }, tenant);
    const watched = (): string[] => service.status().map((status) => status.mailbox).sort();
    const settled = (...hids: string[]) => until(() => hids.every((hid) => settledIn(herp, imap, hid)), "the watchers have settled in");
    return { herp, tenantA, tenantB, imap, socket, source, service, mailbox, watched, settled };
}

describe("MailboxWatcher — tags and the import rule", () => {

    /** The stored mail of a subject. */
    const mailOf = (herp: FakeHerp, subject: string): IValues | undefined => herp.all("mail", TENANT).find((mail) => mail.mailSubject === subject);

    it("stores the tags of a mail with it and never takes junk in, by its keyword or by its spam header", async () => {
        const { herp, imap, watcher, sync, subjects } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["\\Seen", "Rechnung", "$Forwarded"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Gewinnspiel"), { flags: ["$Junk"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Billige Uhren", undefined, undefined, { headers: { "X-Spam-Flag": "YES" } }));

        watcher.start();
        await until(() => sync().inboxLastUid === 3, "the inbox is read");

        expect(subjects()).toEqual(["Anfrage Flyer"]);
        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["rechnung"]);
        // The junk mail was left out by its flags, before a download; the spam header needed one.
        expect(imap.downloads).toBe(2);
    });

    it("adds a new tag to the vocabulary 'mailTags' before it writes it, and leaves a retired one out", async () => {
        const { herp, imap, watcher, sync } = watcherSetup();
        herp.addVocabulary("mailTags", { jh: { label: "Johannes Hoffmann", active: true }, alt: { label: "Alt", active: false } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["Rechnung", "jh", "alt"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Nachfrage"), { flags: ["rechnung"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");

        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["jh", "rechnung"]);
        expect(mailOf(herp, "Nachfrage")?.mailTags).toEqual(["rechnung"]);
        expect(herp.vocabularyCalls).toEqual(["POST /vocabularies/mailTags/terms Rechnung"]);
        expect(herp.terms("mailTags")).toEqual({
            jh: { label: "Johannes Hoffmann", active: true },
            alt: { label: "Alt", active: false },
            rechnung: { label: "Rechnung", active: true },
        });
    });

    it("creates the vocabulary 'mailTags' when it is missing", async () => {
        const { herp, imap, watcher, sync } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["$label1"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 1, "the inbox is read");

        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["label1"]);
        expect(herp.vocabularyCalls).toEqual(["POST /vocabularies mailTags", "POST /vocabularies/mailTags/terms $label1"]);
    });

    it("stores a mail without tags while the vocabulary fails, tells it once, and brings the tags in once it works again", async () => {
        const { herp, log, imap, watcher, sync, subjects, settled } = watcherSetup();
        herp.addVocabulary("mailTags");
        herp.vocabularyDown = true;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["Rechnung"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Nachfrage"), { flags: ["herp"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");
        await settled();

        expect(subjects()).toEqual(["Anfrage Flyer", "Nachfrage"]);
        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toBeUndefined();
        expect(mailOf(herp, "Nachfrage")?.mailTags).toBeUndefined();
        const told = log.calls.filter((call) => call.op === "error" && call.subject === "vocabulary:mailTags");
        expect(told.length).toBeGreaterThan(0);
        expect(new Set(log.posted).size).toBe(log.posted.length);
        expect(log.posted.filter((message) => message.includes("vocabulary"))).toHaveLength(1);

        herp.vocabularyDown = false;
        await watcher.syncNow();

        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["rechnung"]);
        expect(mailOf(herp, "Nachfrage")?.mailTags).toEqual(["herp"]);
    });

    for (const condstore of [true, false]) {
        it(`brings in the tag of a mail read late while the vocabulary failed, once it works again (${condstore ? "CONDSTORE" : "no CONDSTORE"})`, async () => {
            const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
            herp.addVocabulary("mailTags", { herp: { label: "herp", active: true } });
            imap.condstore = condstore;
            imap.deliver(ADDRESS, "INBOX", await rawMail("Später markiert"));
            watcher.start();
            await settled();
            expect(subjects()).toEqual([]);

            // Tagged on the server while herp's vocabulary is away: the mail comes in without its tag.
            herp.vocabularyDown = true;
            imap.flag(ADDRESS, "INBOX", 1, "herp");
            imap.listening(hid)?.flagsChanged();
            await until(() => subjects().length === 1, "the tagged mail is read");
            await settle();
            expect(mailOf(herp, "Später markiert")?.mailTags).toBeUndefined();
            // The MODSEQ of the pass before stays: a restart would look at the mail again.
            if (condstore) expect(sync().inboxModseq).not.toBe(String(imap.folder(ADDRESS, "INBOX").highestModseq));

            herp.vocabularyDown = false;
            await watcher.syncNow();

            expect(mailOf(herp, "Später markiert")?.mailTags).toEqual(["herp"]);
            if (condstore) expect(sync().inboxModseq).toBe(String(imap.folder(ADDRESS, "INBOX").highestModseq));
        });
    }

    it("brings in the tag of a sent reply read by the reply lookup while the vocabulary failed (CONDSTORE)", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        const us = `HIS Verkauf <${ADDRESS}>`;
        herp.addVocabulary("mailTags", { herp: { label: "herp", active: true } });
        imap.condstore = true;
        imap.sentFolders.set(ADDRESS, "Sent");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"));
        imap.deliver(ADDRESS, "Sent", await rawMail("Re: Anfrage Flyer", us, "kunde@example.org", { inReplyTo: messageIdOf("Anfrage Flyer") }), { flags: ["Erledigt"] });
        watcher.start();
        await settled();
        expect(sync().sentLastUid).toBe(1);

        herp.vocabularyDown = true;
        imap.flag(ADDRESS, "INBOX", 1, "herp");
        imap.listening(hid)?.flagsChanged();
        await until(() => subjects().length === 2, "the mail and its reply are in herp");
        await settle();
        expect(mailOf(herp, "Re: Anfrage Flyer")?.mailTags).toBeUndefined();

        herp.vocabularyDown = false;
        await watcher.syncNow();

        expect(mailOf(herp, "Re: Anfrage Flyer")?.mailTags).toEqual(["erledigt"]);
        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["herp"]);
    });

    it("creates the vocabulary 'mailTags' under the rule 'Only mails with this tag' before any mail came in", async () => {
        const { herp, watcher, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword" } });

        watcher.start();
        await settled();

        expect(subjects()).toEqual([]);
        expect(herp.vocabularyCalls).toEqual(["POST /vocabularies mailTags"]);
        expect(herp.terms("mailTags")).toEqual({});
        // Found once, it is not asked for again.
        await watcher.syncNow();
        expect(herp.vocabularyCalls).toEqual(["POST /vocabularies mailTags"]);
    });

    it("keeps a retired term on a mail that holds it, at its place, while a new mail does not get it", async () => {
        const { herp, imap, watcher, settled, restart } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["Rechnung", "jh"] });
        watcher.start();
        await settled();
        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["jh", "rechnung"]);

        // An admin retires "jh"; on the server the mail loses "Rechnung" and keeps "jh".
        const terms = herp.terms("mailTags") ?? {};
        terms.jh = { ...terms.jh, active: false };
        imap.flag(ADDRESS, "INBOX", 1, "jh");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Nachfrage"), { flags: ["jh", "Rechnung"] });
        const next = await restart(watcher);
        next.start();
        await until(() => mailOf(herp, "Nachfrage") !== undefined, "the new mail is in herp");
        await next.syncNow();

        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["jh"]);
        expect(mailOf(herp, "Nachfrage")?.mailTags).toEqual(["rechnung"]);
    });

    it("takes the mails of the rule's term by its label, also when a retired term has the key the keyword makes", async () => {
        const { herp, imap, watcher, sync, subjects } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "jh2" } });
        herp.addVocabulary("mailTags", { jh: { label: "jh (old)", active: false }, jh2: { label: "jh", active: true }, term: { label: "123", active: true } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Für Johannes"), { flags: ["jh"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Für niemand"), { flags: ["123"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");

        expect(subjects()).toEqual(["Für Johannes"]);
        expect(mailOf(herp, "Für Johannes")?.mailTags).toEqual(["jh2"]);
        expect(herp.vocabularyCalls).toEqual([]);
    });

    it("takes the mails of the rule's term under 'Only mails with this tag', by the keyword the core made its key of", async () => {
        const { herp, imap, watcher, sync, subjects } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "label1" } });
        herp.addVocabulary("mailTags", { label1: { label: "Important", active: true } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Wichtig"), { flags: ["$label1"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Unwichtig"), { flags: ["$label2"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");

        expect(subjects()).toEqual(["Wichtig"]);
        expect(mailOf(herp, "Wichtig")?.mailTags).toEqual(["label1"]);
        expect(herp.vocabularyCalls).toEqual([]);
    });

    it("takes only the mails with its tag, in any case, under the rule 'Only mails with this tag' — the others not even downloaded", async () => {
        const { imap, watcher, sync, subjects } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "Herp" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Mit Tag"), { flags: ["herp"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Ohne Tag"), { flags: ["Rechnung"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Gross geschrieben"), { flags: ["HERP"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Mit Tag im Junk"), { flags: ["herp", "Junk"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 4, "the inbox is read");

        expect(subjects()).toEqual(["Mit Tag", "Gross geschrieben"]);
        expect(imap.downloads).toBe(2);
    });

    it("takes only the mails with any tag under the rule 'Only mails with a tag'", async () => {
        const { imap, watcher, sync, subjects } = watcherSetup({ values: { mailboxImportRule: "anyKeyword" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Mit Tag"), { flags: ["Rechnung"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Nur weitergeleitet"), { flags: ["\\Seen", "$Forwarded"] });

        watcher.start();
        await until(() => sync().inboxLastUid === 2, "the inbox is read");

        expect(subjects()).toEqual(["Mit Tag"]);
    });

    it("takes a sent mail under a rule only when it matches, or belongs to a conversation herp has", async () => {
        const { imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["herp"] });
        watcher.start();
        await until(() => sync().inboxLastUid === 1, "the inbox is read");
        await settled();
        const us = `HIS Verkauf <${ADDRESS}>`;
        imap.sentFolders.set(ADDRESS, "Sent");
        imap.deliver(ADDRESS, "Sent", await rawMail("Re: Anfrage Flyer", us, "kunde@example.org", { inReplyTo: messageIdOf("Anfrage Flyer") }));
        imap.deliver(ADDRESS, "Sent", await rawMail("Privat", us, "freund@example.org"));
        imap.deliver(ADDRESS, "Sent", await rawMail("Angebot A-1", us, "kunde@example.org"), { flags: ["herp"] });

        await watcher.syncNow();

        expect(sync().sentLastUid).toBe(3);
        expect(subjects()).toEqual(["Anfrage Flyer", "Re: Anfrage Flyer", "Angebot A-1"]);
    });

    it("brings a changed tag of a stored mail into herp as a normal update when the server pushes the change (no CONDSTORE)", async () => {
        const { herp, hid, imap, watcher, settled } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["Neu"] });
        watcher.start();
        await settled();
        const stored = String(mailOf(herp, "Anfrage Flyer")?._hid);
        const writes = herp.writes.length;

        imap.flag(ADDRESS, "INBOX", 1, "\\Seen", "Rechnung");
        imap.listening(hid)?.flagsChanged();
        await until(() => JSON.stringify(herp.get(stored)?.mailTags) === JSON.stringify(["rechnung"]), "the new tag is in herp");

        expect(herp.writes.slice(writes).filter((write) => write.hid === stored)).toEqual([{ op: "update", hid: stored, tenant: TENANT, values: { mailTags: ["rechnung"] } }]);
        // Without CONDSTORE every pass reads the flags of the window, and no MODSEQ is kept.
        expect(imap.changedSinceCalls).toEqual([]);
        expect(readMailbox(herp.get(hid) ?? { _hid: hid }).sync.inboxModseq).toBeUndefined();
    });

    it("reads an inbox mail the rule left out once it gets the tag inside the import window, but not an older one", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Später markiert"));
        imap.deliver(ADDRESS, "INBOX", await rawMail("Alte Mail"), { date: new Date(Date.now() - 40 * 24 * HOUR) });
        watcher.start();
        await settled();
        expect(sync().inboxLastUid).toBe(2);
        expect(subjects()).toEqual([]);

        imap.flag(ADDRESS, "INBOX", 1, "herp");
        imap.flag(ADDRESS, "INBOX", 2, "herp");
        imap.listening(hid)?.flagsChanged();
        await until(() => subjects().length === 1, "the tagged mail is read");
        await settle();

        expect(subjects()).toEqual(["Später markiert"]);
        expect(mailOf(herp, "Später markiert")).toMatchObject({ mailTags: ["herp"], mailImapUid: 1, mailDirection: "in", mailAssignment: "open" });
    });

    it("reads the mails a changed rule lets in, inside the import window, as soon as the rule changes", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Ohne Tag"));
        watcher.start();
        await settled();
        expect(subjects()).toEqual([]);

        // No new mail and no changed flags: the new rule alone reads the inbox.
        watcher.update({ ...readMailbox(herp.get(hid) ?? { _hid: hid }), importRule: "all", tenant: TENANT });
        await until(() => subjects().length === 1, "the mail is read");

        expect(subjects()).toEqual(["Ohne Tag"]);
        await until(() => sync().inboxRule === "all:", "the new rule is saved");
    });

    it("reads the mails a new rule lets in after a restart, also from a CONDSTORE server with a saved MODSEQ", async () => {
        const { imap, watcher, sync, subjects, settled, restart } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.condstore = true;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Angebot A-1"), { flags: ["Angebot"] });
        watcher.start();
        await settled();
        expect(subjects()).toEqual([]);
        expect(sync()).toMatchObject({ inboxRule: "keyword:herp", inboxModseq: String(imap.folder(ADDRESS, "INBOX").highestModseq) });

        // The rule changed while the app was away: nothing in the folder changed since the MODSEQ.
        const next = await restart(watcher, { mailboxImportKeyword: "Angebot" });
        next.start();
        await until(() => subjects().length === 1, "the mail the new rule lets in is read");

        expect(subjects()).toEqual(["Angebot A-1"]);
        await until(() => sync().inboxRule === "keyword:angebot", "the new rule is saved");
    });

    it("does not read a mail deleted in herp again under 'all' — not after a restart, not when its flags change", async () => {
        const { herp, hid, imap, watcher, subjects, settled, restart, nextSave } = watcherSetup();
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"));
        watcher.start();
        await settled();
        herp.softDelete(String(mailOf(herp, "Anfrage Flyer")?._hid));
        const downloads = imap.downloads;
        const writes = herp.writes.length;

        const started = nextSave();
        const next = await restart(watcher);
        next.start();
        await started;
        imap.flag(ADDRESS, "INBOX", 1, "\\Seen", "Rechnung");
        const changed = nextSave();
        imap.listening(hid)?.flagsChanged();
        await changed;

        expect(subjects()).toEqual([]);
        expect(imap.downloads).toBe(downloads);
        // No conversation started for it and removed again.
        expect(herp.writes.slice(writes).filter((write) => write.op !== "update" || write.hid !== hid)).toEqual([]);
    });

    it("keeps a mail read once out of the late import under a rule — deleted in herp, or spam by its header — also after a restart", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled, restart, nextSave } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["herp"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Billige Uhren", undefined, undefined, { headers: { "X-Spam-Flag": "YES" } }), { flags: ["herp"] });
        watcher.start();
        await settled();
        expect(subjects()).toEqual(["Anfrage Flyer"]);
        expect(imap.downloads).toBe(2);
        expect(sync().inboxRead).toBe("1:2");
        herp.softDelete(String(mailOf(herp, "Anfrage Flyer")?._hid));
        const writes = herp.writes.length;

        const started = nextSave();
        const next = await restart(watcher);
        next.start();
        await started;
        imap.flag(ADDRESS, "INBOX", 1, "herp", "Rechnung");
        imap.flag(ADDRESS, "INBOX", 2, "herp", "Rechnung");
        const changed = nextSave();
        imap.listening(hid)?.flagsChanged();
        await changed;

        expect(subjects()).toEqual([]);
        expect(imap.downloads).toBe(2);
        expect(herp.writes.slice(writes).filter((write) => write.op !== "update" || write.hid !== hid)).toEqual([]);
    });

    it("reads a sent reply the Sent folder passed before its inbox mail got the tag", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        const us = `HIS Verkauf <${ADDRESS}>`;
        imap.sentFolders.set(ADDRESS, "Sent");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"));
        imap.deliver(ADDRESS, "Sent", await rawMail("Re: Anfrage Flyer", us, "kunde@example.org", { inReplyTo: messageIdOf("Anfrage Flyer") }));
        imap.deliver(ADDRESS, "Sent", await rawMail("Privat", us, "freund@example.org"));
        watcher.start();
        await settled();
        expect(sync().sentLastUid).toBe(2);
        expect(subjects()).toEqual([]);

        // Answered first, tagged afterwards.
        imap.flag(ADDRESS, "INBOX", 1, "herp");
        imap.listening(hid)?.flagsChanged();
        await until(() => subjects().length === 2, "the mail and its reply are in herp");
        await settle();

        const asked = mailOf(herp, "Anfrage Flyer");
        expect(subjects()).toEqual(["Anfrage Flyer", "Re: Anfrage Flyer"]);
        expect(mailOf(herp, "Re: Anfrage Flyer")).toMatchObject({ mailDirection: "out", mailImapFolder: "Sent", mailImapUid: 1, mailParent: asked?._hid, mailThread: asked?.mailThread });
    });

    it("reads a sent reply on the first sync also when the Sent folder is read before the inbox", async () => {
        const { imap, watcher, sync, subjects } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        const us = `HIS Verkauf <${ADDRESS}>`;
        imap.sentFolders.set(ADDRESS, "Sent");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["herp"] });
        imap.deliver(ADDRESS, "Sent", await rawMail("Re: Anfrage Flyer", us, "kunde@example.org", { inReplyTo: messageIdOf("Anfrage Flyer") }));
        imap.lastingGate = new Gate();
        watcher.start();
        await until(() => sync().sentLastUid === 1, "the Sent folder is read");
        expect(subjects()).toEqual([]);

        imap.lastingGate.open();
        await until(() => subjects().length === 2, "the mail and its reply are in herp");

        expect(subjects()).toEqual(["Anfrage Flyer", "Re: Anfrage Flyer"]);
    });

    it("asks a CONDSTORE server only for the mails changed since the saved MODSEQ, and saves the new one", async () => {
        const { herp, hid, imap, watcher, sync, subjects, settled } = watcherSetup({ values: { mailboxImportRule: "keyword", mailboxImportKeyword: "herp" } });
        imap.condstore = true;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"), { flags: ["herp"] });
        imap.deliver(ADDRESS, "INBOX", await rawMail("Später markiert"));
        watcher.start();
        await settled();
        const inbox = imap.folder(ADDRESS, "INBOX");
        // The first pass has no MODSEQ yet: it reads the window once and keeps the folder's.
        expect(sync().inboxModseq).toBe(String(inbox.highestModseq));
        expect(imap.changedSinceCalls).toEqual([]);
        const saved = String(inbox.highestModseq);
        const reads = imap.flagReads.length;

        imap.flag(ADDRESS, "INBOX", 1, "herp", "Rechnung");
        imap.flag(ADDRESS, "INBOX", 2, "herp");
        imap.listening(hid)?.flagsChanged();
        await until(() => subjects().length === 2 && sync().inboxModseq === String(inbox.highestModseq), "the changes are in herp");

        expect(imap.changedSinceCalls).toEqual([saved]);
        // No flags of the whole window: only the new mail's of the read before the pass (none here).
        expect(imap.flagReads.slice(reads)).toEqual([]);
        expect(mailOf(herp, "Anfrage Flyer")?.mailTags).toEqual(["herp", "rechnung"]);
        expect(mailOf(herp, "Später markiert")?.mailTags).toEqual(["herp"]);
        expect(herp.get(hid)?.mailboxSync).toMatchObject({ inboxModseq: String(inbox.highestModseq) });
    });

    it("drops the saved MODSEQ when the server renumbered the folder", async () => {
        const { imap, watcher, sync, settled } = watcherSetup({ sync: { inboxUidValidity: "1600000000", inboxLastUid: 9, inboxModseq: "500" } });
        imap.condstore = true;
        imap.deliver(ADDRESS, "INBOX", await rawMail("Anfrage Flyer"));
        watcher.start();
        await settled();

        expect(imap.changedSinceCalls).toEqual([]);
        expect(sync()).toMatchObject({ inboxUidValidity: UIDVALIDITY, inboxModseq: String(imap.folder(ADDRESS, "INBOX").highestModseq) });
    });

    it("logs a failing keyword pass once and keeps receiving mail", async () => {
        const { hid, imap, log, creates, watcher, sync, subjects, settled } = watcherSetup();
        creates.failTagLookups = new Error("Request failed with status code 503");
        imap.deliver(ADDRESS, "INBOX", await rawMail("Erste Mail"));
        watcher.start();
        await settled();

        expect(subjects()).toEqual(["Erste Mail"]);
        expect(sync().lastError).toBe("Reading the tags of \"INBOX\" failed: Request failed with status code 503");
        expect(log.errors(`${hid}:keywords:INBOX`)).toEqual(["Mailbox \"sales\": Reading the tags of \"INBOX\" failed: Request failed with status code 503"]);

        imap.deliver(ADDRESS, "INBOX", await rawMail("Zweite Mail"));
        imap.listening(hid)?.announce();
        await until(() => subjects().length === 2, "the next mail is read");
        expect(log.errors(`${hid}:keywords:INBOX`)).toHaveLength(2);
        expect(log.posted.filter((message) => message.includes("Reading the tags"))).toHaveLength(1);

        creates.failTagLookups = undefined;
        imap.listening(hid)?.announce();
        await until(() => log.calls.some((call) => call.op === "resolved" && call.subject === `${hid}:keywords:INBOX`), "the pass works again");
        await until(() => sync().lastError === undefined, "the error is cleared");
    });
});

describe("ReceiveService", () => {

    it("starts one watcher per receiving mailbox of every tenant, each reading into its tenant", async () => {
        const { herp, tenantA, tenantB, imap, service, mailbox, watched, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        mailbox(tenantA, "sendonly", { mailboxReceive: false });
        mailbox(tenantA, "noserver", { mailboxImapHost: "" });
        mailbox(tenantA, "retired", { mailboxActive: false });
        const office = mailbox(tenantB, "office");
        imap.deliver("sales@his-print.de", "INBOX", await rawMail("Anfrage an A"));
        imap.deliver("office@his-print.de", "INBOX", await rawMail("Anfrage an B"));

        await service.start();
        await settled(sales, office);

        expect(watched()).toEqual([sales, office].sort());
        expect(new Set(imap.sessions.map((session) => session.mailbox.hid))).toEqual(new Set([sales, office]));
        expect(imap.listening(sales)?.mailbox.tenant).toBe(tenantA);
        expect(imap.listening(office)?.mailbox.tenant).toBe(tenantB);
        expect(herp.all("mail", tenantA).map((mail) => mail.mailSubject)).toEqual(["Anfrage an A"]);
        expect(herp.all("mail", tenantB).map((mail) => mail.mailSubject)).toEqual(["Anfrage an B"]);
    });

    it("restarts a mailbox's watcher when an event shows its IMAP host changed", async () => {
        const { herp, tenantA, imap, socket, service, mailbox, watched, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        await service.start();
        await settled(sales);
        const before = imap.listening(sales);

        await herp.content.updateRaw(sales, { mailboxImapHost: "imap2.his" }, { tenant: tenantA });
        socket.log("update", sales, tenantA);
        await until(() => imap.listening(sales)?.mailbox.imap?.host === "imap2.his", "the watcher connects to the new host");

        expect(before?.loggedOut).toBe(true);
        expect(watched()).toEqual([sales]);
        expect(imap.sessions.filter((session) => session.listening && session.usable)).toHaveLength(1);
    });

    it("keeps the watcher on an event that changes nothing about the connection — the app's own sync write — and hands it the new record", async () => {
        const { herp, tenantA, imap, socket, source, service, mailbox, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        await service.start();
        await settled(sales);
        const listening = imap.listening(sales);
        const connects = imap.attempts;

        // The sync state the watcher wrote comes back as an event of the record.
        socket.log("update", sales, tenantA);
        await until(() => source.mailboxReads === 1, "the event is followed");
        await settle();

        expect(imap.attempts).toBe(connects);
        expect(listening?.usable).toBe(true);

        await herp.content.updateRaw(sales, { mailboxKey: "verkauf", mailboxSenderName: "HIS Verkauf" }, { tenant: tenantA });
        socket.log("update", sales, tenantA);
        await until(() => source.mailboxReads === 2, "the second event is followed");
        await settle();

        expect(imap.attempts).toBe(connects);
        expect(listening?.usable).toBe(true);
        expect(service.status()).toEqual([expect.objectContaining({ mailbox: sales, key: "verkauf", connected: true })]);
    });

    it("stops a mailbox's watcher when Receive is switched off, and when the mailbox is deleted", async () => {
        const { herp, tenantA, imap, socket, service, mailbox, watched, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        const support = mailbox(tenantA, "support");
        await service.start();
        await settled(sales, support);
        const salesSession = imap.listening(sales);
        const supportSession = imap.listening(support);
        const connects = imap.attempts;

        await herp.content.updateRaw(sales, { mailboxReceive: false }, { tenant: tenantA });
        socket.log("update", sales, tenantA);
        await until(() => salesSession?.loggedOut === true, "the watcher of sales stops");

        expect(watched()).toEqual([support]);

        await herp.content.deleteRaw(support, { tenant: tenantA });
        socket.log("delete", support, tenantA);
        await until(() => supportSession?.loggedOut === true, "the watcher of support stops");
        await settle();

        expect(watched()).toEqual([]);
        expect(imap.attempts).toBe(connects);
    });

    it("reads the mailboxes again when the socket reconnects, not on its first connect", async () => {
        const { herp, tenantA, tenantB, imap, socket, source, service, mailbox, watched, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        const old = mailbox(tenantA, "old");
        await service.start();
        // The first connect follows the read of start().
        socket.connect();
        await settled(sales, old);
        await settle();

        expect(source.tenantReads).toBe(1);

        // Missed while the socket was away: a mailbox added in one tenant, one removed in the other.
        const office = mailbox(tenantB, "office");
        herp.records.delete(old);
        const oldSession = imap.listening(old);
        socket.connect();
        await until(() => imap.listening(office) !== undefined && oldSession?.loggedOut === true, "the watchers follow the mailboxes");

        expect(source.tenantReads).toBe(2);
        expect(watched()).toEqual([sales, office].sort());
    });

    it("fetchNow reads the mailboxes again, reads every folder now and answers with a status per mailbox", async () => {
        const { herp, tenantA, tenantB, imap, service, mailbox, settled } = serviceSetup();
        const sales = mailbox(tenantA, "sales");
        const office = mailbox(tenantB, "office");
        await service.start();
        await settled(sales, office);

        // A mail the server did not announce, a Sent folder that shows up, a mailbox created without an event.
        imap.deliver("sales@his-print.de", "INBOX", await rawMail("Ohne IDLE angekommen"));
        imap.sentFolders.set("office@his-print.de", "Sent");
        imap.deliver("office@his-print.de", "Sent", await rawMail("Angebot B-1", "office@his-print.de", "kunde@example.org"));
        const late = mailbox(tenantA, "late");

        const statuses = await service.fetchNow();

        expect(herp.all("mail", tenantA).map((mail) => mail.mailSubject)).toEqual(["Ohne IDLE angekommen"]);
        expect(herp.all("mail", tenantB)).toEqual([expect.objectContaining({ mailSubject: "Angebot B-1", mailDirection: "out", mailImapFolder: "Sent" })]);
        expect(statuses).toHaveLength(3);
        const byKey = new Map(statuses.map((status) => [status.key, status]));
        expect(byKey.get("sales")).toMatchObject({ mailbox: sales, address: "sales@his-print.de", connected: true, inboxLastUid: 1, lastSyncAt: expect.any(String) });
        expect(byKey.get("office")).toMatchObject({ mailbox: office, address: "office@his-print.de", connected: true, sentFolder: "Sent", sentLastUid: 1 });
        expect(byKey.get("late")).toMatchObject({ mailbox: late, address: "late@his-print.de" });
        expect(statuses.map((status) => status.lastError)).toEqual([undefined, undefined, undefined]);
    });
});
