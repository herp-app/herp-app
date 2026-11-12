import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IEventSocket } from "../receive/receiveService.js";
import type { ISystemLog } from "../receive/systemLog.js";
import type { Assignment, IThreadContentClient } from "./threadSummary.js";
import { FakeHerp } from "../testing/fakeHerp.js";
import { herpSystemLog } from "../receive/systemLog.js";
import { MailboxNames, SNIPPET_MAX, SummaryRefusedError, ThreadSummaries, changedFields, snippetOf, summarize } from "./threadSummary.js";
import { ThreadSummaryService, recomputeResponse } from "./threadSummaryService.js";

/**
 * @file Specs of the conversation summaries against an in-memory herp and a
 * fake event socket. The summary counts the mails that went out or came in
 * (a failed or pending send does not count), one per Message-ID and a mail
 * without one on its own, takes sender, direction and snippet from the mail
 * with the latest date, cuts the snippet at a word boundary, and writes only
 * the fields that changed, without a version; a conversation that is gone is
 * passed over and a refused write is told as a missing permission. The names
 * of the mailboxes follow their order (a nameless one by its address, one
 * that is gone left out), follow a rename, carry nothing else of a mailbox,
 * and each mailbox is read once per recompute, burst and run of the task — a
 * failed read is read again, a refused one is told as a refused read, and a
 * burst that never ends reads the names again after the max wait. The
 * service recomputes a conversation once per burst of mail events, follows a
 * mail into the conversation it moved to and recomputes both, recomputes the
 * conversation of a removed mail it never saw, tells a refused write once and
 * does not try it again (a recompute that wrote nothing does not clear that),
 * catches up on the first connect and on a reconnect, and the task walks every
 * conversation of every tenant. The links of a conversation are the links of
 * its mails, each once, in the order they first show up; its assignment is
 * "assigned" when a mail has a link or is assigned, else "open" while a
 * received mail is open, else "none". A failed or pending send adds its
 * links and assignment though it is not counted, a removed mail adds
 * neither, the category and the assignees are never written, and the task
 * fills the new fields in on conversations from before them (the links even
 * when empty).
 */

type Options = { tenant?: string | null; skipVersion?: boolean };

/** A conversation that no longer exists (folded into another one). */
const GONE_THREAD = "Content__email__mailThread.6ae9eb2e3c297dfd2913d9d6";

/**
 * FakeHerp's content client with what the summaries rely on besides: pages (`skip`) with the total
 * in `length`, `$gte` on `updatedAt`, removed records left out of lists but read by their hid (the
 * core's soft delete), the options of every update, and reads and updates refused on request.
 */
class SummaryHerp {
    public readonly herp = new FakeHerp();
    public readonly updates: Array<{ hid: string; values: Record<string, unknown>; options?: Options }> = [];
    public readonly lists: Array<{ entity: string; skip: number }> = [];
    /** Every record read by its hid, with the tenant it was read in. */
    public readonly reads: Array<{ hid: string; tenant?: string | null }> = [];
    /** Every update attempt, refused ones included. */
    public updateAttempts = 0;
    /** Answers updates with this HTTP status instead of writing. */
    public refuseUpdates?: number;
    /** Answers the read of these records by their hid with the HTTP status given instead. */
    public readonly refusedReads = new Map<string, number>();

    public readonly content: IThreadContentClient = {
        getRaw: <T extends IValues>(id: string, query?: RestApiQueryString, options?: Options): Promise<T> => {
            this.reads.push({ hid: id, tenant: options?.tenant });
            const refused = this.refusedReads.get(id);
            if (refused) return Promise.reject(Object.assign(new Error(`${refused} ${id}`), { response: { status: refused } }));
            return this.herp.content.getRaw<T>(id, query, options);
        },
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: Options): Promise<IListResponse<T>> => {
            const found = await this.herp.content.listRaw<T>(bundle, entity, { filter: params?.filter, limit: Number.MAX_SAFE_INTEGER }, options);
            const since = params?.filter ? (JSON.parse(params.filter) as { fields?: { updatedAt?: { $gte?: string } } }).fields?.updatedAt?.$gte : undefined;
            const live = found.data.filter((record) => record.deleted !== true);
            const data = since === undefined ? live : live.filter((record) => typeof record.updatedAt === "string" && record.updatedAt >= since);
            const skip = params?.skip ?? 0;
            this.lists.push({ entity, skip });
            return { data: data.slice(skip, skip + (params?.limit ?? 100)), length: data.length };
        },
        updateRaw: async <T extends IValues>(id: string, content: Partial<T>, options?: Options): Promise<T> => {
            this.updateAttempts++;
            if (this.refuseUpdates) throw Object.assign(new Error(`${this.refuseUpdates} ${id}`), { response: { status: this.refuseUpdates } });
            this.updates.push({ hid: id, values: { ...content }, options });
            return this.herp.content.updateRaw<T>(id, content, options);
        },
    };

    /** A conversation as the core creates it now: the links start with the field's default []. */
    public thread(tenant?: string, values: Record<string, unknown> = {}): string {
        return this.herp.add("mailThread", { threadSubject: "Offer", threadLinks: [], ...values }, tenant);
    }

    /** A conversation from before 0.5.0: it has no links and no assignment stored at all. */
    public oldThread(values: Record<string, unknown>): string {
        return this.herp.add("mailThread", { threadSubject: "Offer", ...values });
    }

    public mail(thread: string, values: Record<string, unknown> = {}, tenant?: string): string {
        return this.herp.add("mail", {
            mailThread: thread,
            mailDirection: "in",
            mailFrom: "kunde@example.org",
            mailFromName: "Max Kunde",
            mailText: "Hello",
            mailDate: "2026-11-02T10:00:00.000Z",
            ...values,
        }, tenant);
    }

    /** A mailbox with everything the app must never write anywhere: its IMAP login. */
    public mailbox(values: Record<string, unknown>, tenant?: string): string {
        return this.herp.add("mailbox", {
            mailboxAddress: "verkauf@his-print.de",
            mailboxImapHost: "imap.his-print.de",
            mailboxUser: "imap-login-user",
            mailboxPassword: "imap-secret-password",
            ...values,
        }, tenant);
    }

    /** How often a record was read by its hid. */
    public readsOf(hid: string): number {
        return this.reads.filter((read) => read.hid === hid).length;
    }

    /** A mail moved to another conversation, as a fold or a user writes it. */
    public async move(mail: string, thread: string, tenant?: string): Promise<void> {
        await this.herp.content.updateRaw(mail, { mailThread: thread }, { tenant });
    }

    /** A record removed the core's way: flagged, still read by its hid, no longer listed. */
    public softDelete(hid: string): void {
        const record = this.herp.records.get(hid);
        if (!record) throw new Error(`${hid} is gone`);
        record.values = { ...record.values, deleted: true, updatedAt: new Date(Date.now()).toISOString() };
    }

    public values(hid: string): IValues {
        const values = this.herp.get(hid);
        if (!values) throw new Error(`${hid} is gone`);
        return values;
    }
}

/** A content event of a mail record, as the socket delivers it. */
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

    /** herp wrote a mail record. */
    public log(action: "create" | "update" | "delete", hid: string, tenant = "default"): void {
        this._emit("log", { action, payload: { content: hid, data: { tenant, actor: "Content__system__users.6ae9eb2ec4015d7b49b1f0ae" } } });
    }

    public connect(): void {
        this._emit("connect", {});
    }

    private _emit(event: "log" | "connect", entry: IContentEvent): void {
        for (const entryListener of this._listeners) {
            if (entryListener.event === event) entryListener.listener(entry);
        }
    }
}

/** Records what the service reports and passes it through herp's real once-per-cause log. */
class RecordingLog implements ISystemLog {
    public readonly errors: Array<{ subject: string; message: string; details?: string }> = [];
    /** The entries that reached herp's system log. */
    public readonly posted: unknown[] = [];
    private readonly _log = herpSystemLog({
        post: async <T>(_path: string, content: unknown): Promise<{ data: T }> => {
            this.posted.push(content);
            return { data: {} as T };
        },
    });

    public error(subject: string, message: string, details?: string): void {
        this.errors.push({ subject, message, details });
        this._log.error(subject, message, details);
    }

    public resolved(subject: string): void {
        this._log.resolved(subject);
    }
}

/** A few turns of the real event loop: lets the fake herp's calls finish. */
async function turns(count = 20): Promise<void> {
    for (let turn = 0; turn < count; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Fake time passes, and whatever it set off finishes. */
async function advance(ms: number): Promise<void> {
    await jest.advanceTimersByTimeAsync(ms);
    await turns();
}

const running: Array<{ stop(): Promise<void> }> = [];

beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
    await Promise.all(running.splice(0).map((entry) => entry.stop()));
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe("summarize", () => {
    it("counts a mail once per Message-ID, a mail without one on its own, and no failed or pending send", () => {
        const summary = summarize([
            { _hid: "Content__email__mail.1", mailMessageId: "<a@example.org>", mailMailbox: "Content__email__mailbox.sales", mailDate: "2026-11-01T09:00:00.000Z" },
            // The same mail, received in a second mailbox.
            { _hid: "Content__email__mail.2", mailMessageId: "<a@example.org>", mailMailbox: "Content__email__mailbox.office", mailDate: "2026-11-01T09:00:00.000Z" },
            { _hid: "Content__email__mail.3", mailDate: "2026-11-01T10:00:00.000Z" },
            { _hid: "Content__email__mail.4", mailDate: "2026-11-01T11:00:00.000Z" },
            { _hid: "Content__email__mail.5", mailMessageId: "<b@example.org>", mailStatus: "failed", mailMailbox: "Content__email__mailbox.failed", mailDate: "2026-11-03T09:00:00.000Z" },
            { _hid: "Content__email__mail.6", mailMessageId: "<c@example.org>", mailStatus: "sending", mailDate: "2026-11-03T10:00:00.000Z" },
            { _hid: "Content__email__mail.7", mailMessageId: "<d@example.org>", mailStatus: "sent", mailMailbox: "Content__email__mailbox.sales", mailDate: "2026-11-02T09:00:00.000Z" },
        ]);
        expect(summary.threadMailCount).toBe(4);
        expect(summary.threadMailboxes).toEqual(["Content__email__mailbox.sales", "Content__email__mailbox.office"]);
    });

    it("takes sender, direction and snippet from the mail with the latest date, in whatever order the mails are listed", () => {
        const summary = summarize([
            { _hid: "Content__email__mail.1", mailDirection: "out", mailFrom: "verkauf@his-print.de", mailFromName: "HIS Verkauf", mailText: "Our offer", mailDate: "2026-11-02T12:00:00.000Z", mailStatus: "sent" },
            { _hid: "Content__email__mail.2", mailDirection: "in", mailFrom: "Kunde@Example.org", mailFromName: "Max Kunde", mailText: "Thanks,\n\n  go   ahead.", mailDate: "2026-11-02T14:30:00.000Z" },
            { _hid: "Content__email__mail.3", mailDirection: "in", mailFrom: "kunde@example.org", mailText: "Request", mailDate: "2026-11-01T08:00:00.000Z" },
        ]);
        expect(summary).toEqual({
            threadLastFrom: "kunde@example.org",
            threadLastFromName: "Max Kunde",
            threadLastDirection: "in",
            threadSnippet: "Thanks, go ahead.",
            threadMailCount: 3,
            threadMailboxes: [],
            threadLinks: [],
            threadAssignment: "open",
        });
    });

    it("gives a conversation without a counted mail count 0 and empty values", () => {
        expect(summarize([{ _hid: "Content__email__mail.1", mailStatus: "failed", mailText: "Never sent", mailFrom: "verkauf@his-print.de" }])).toEqual({
            threadLastFrom: "", threadLastFromName: "", threadLastDirection: null, threadSnippet: "", threadMailCount: 0, threadMailboxes: [],
            threadLinks: [], threadAssignment: "none",
        });
    });

    it("joins the links of the mails, each once, in the order they first show up, oldest mail first", () => {
        const order = "Content__ordermanagement__order.6af576669590a6b0161fe75e";
        const customer = "Content__masterdata__customer.6af576663e77cad6b7993348";
        const inquiry = "Content__ordermanagement__inquiry.6af5766773fc00182ad05289";
        const summary = summarize([
            { _hid: "Content__email__mail.3", mailLinks: [inquiry, customer], mailDate: "2026-11-03T09:00:00.000Z" },
            // Populated references count by their hid.
            { _hid: "Content__email__mail.1", mailLinks: [{ _hid: customer }, order], mailDate: "2026-11-01T09:00:00.000Z" },
            { _hid: "Content__email__mail.2", mailLinks: [order], mailDate: "2026-11-02T09:00:00.000Z" },
            // A removed mail adds no link.
            { _hid: "Content__email__mail.5", mailLinks: ["Content__ordermanagement__order.6af57667863453e4cc2b732e"], deleted: true, mailDate: "2026-11-01T08:00:00.000Z" },
        ]);
        expect(summary.threadLinks).toEqual([customer, order, inquiry]);
        expect(summary.threadAssignment).toBe("assigned");
    });

    it("takes the links of a failed or pending send too, though the send is not counted", () => {
        const order = "Content__ordermanagement__order.6af576669590a6b0161fe75e";
        const inquiry = "Content__ordermanagement__inquiry.6af5766773fc00182ad05289";
        const summary = summarize([
            { _hid: "Content__email__mail.1", mailDirection: "in", mailAssignment: "none", mailDate: "2026-11-01T09:00:00.000Z" },
            { _hid: "Content__email__mail.2", mailDirection: "out", mailLinks: [order], mailStatus: "failed", mailDate: "2026-11-02T09:00:00.000Z" },
            { _hid: "Content__email__mail.3", mailDirection: "out", mailLinks: [inquiry], mailStatus: "sending", mailDate: "2026-11-03T09:00:00.000Z" },
        ]);
        expect(summary.threadLinks).toEqual([order, inquiry]);
        expect(summary.threadAssignment).toBe("assigned");
        expect(summary.threadMailCount).toBe(1);
        expect(summary.threadLastDirection).toBe("in");
    });

    const assignmentCases: Array<[Assignment, string, Array<Record<string, unknown>>]> = [
        ["assigned", "a mail has a link, though a received one is open", [
            { mailDirection: "in" },
            { mailDirection: "out", mailLinks: ["Content__ordermanagement__order.6af576669590a6b0161fe75e"], mailAssignment: "none" },
        ]],
        ["assigned", "a mail is assigned without a link", [{ mailDirection: "in", mailAssignment: "assigned" }, { mailDirection: "in", mailAssignment: "open" }]],
        ["open", "a received mail has no assignment yet", [{ mailDirection: "in" }, { mailDirection: "in", mailAssignment: "none" }]],
        ["open", "a received mail is open", [{ mailDirection: "in", mailAssignment: "open" }, { mailDirection: "out" }]],
        ["none", "only a sent mail is open", [{ mailDirection: "out", mailAssignment: "open" }, { mailDirection: "in", mailAssignment: "none" }]],
        ["assigned", "only a failed send is assigned", [{ mailDirection: "in", mailAssignment: "none" }, { mailDirection: "out", mailStatus: "failed", mailAssignment: "assigned" }]],
        ["none", "the conversation has only a failed send", [{ mailDirection: "out", mailStatus: "failed" }]],
        ["open", "a removed mail was assigned", [{ mailDirection: "in" }, { mailDirection: "in", mailAssignment: "assigned", deleted: true }]],
    ];

    it.each(assignmentCases)("tells the assignment %s when %s", (expected, _when, mails) => {
        const summary = summarize(mails.map((values, index) => ({ ...values, _hid: `Content__email__mail.${index}`, mailDate: `2026-11-0${index + 1}T09:00:00.000Z` })));
        expect(summary.threadAssignment).toBe(expected);
    });
});

describe("snippetOf", () => {
    it("cuts a long text at a word boundary, the ellipsis within the limit", () => {
        const text = Array.from({ length: 60 }, (_, index) => `word${index}`).join(" ");
        const snippet = snippetOf(text);
        expect(snippet.length).toBeLessThanOrEqual(SNIPPET_MAX);
        expect(snippet.endsWith("…")).toBe(true);
        expect(text.startsWith(snippet.slice(0, -1))).toBe(true);
        expect(text.charAt(snippet.length - 1)).toBe(" ");
    });

    it("cuts a text without a word boundary in reach where the limit is", () => {
        const snippet = snippetOf("x".repeat(500));
        expect(snippet).toBe(`${"x".repeat(SNIPPET_MAX - 1)}…`);
    });

    it("keeps a short text whole, leaves out the history a sent reply quotes and pictures written into it", () => {
        expect(snippetOf("Short one.")).toBe("Short one.");
        expect(snippetOf([
            "Thanks, we print it on Monday. [data:image/png;base64,iVBORw0KGgo=]",
            "",
            "On Tue, Oct 28, 2026 at 10:12 AM Max Kunde <kunde@example.org> wrote:",
            "> Please print 500 pieces.",
        ].join("\n"))).toBe("Thanks, we print it on Monday.");
        expect(snippetOf(undefined)).toBe("");
    });
});

describe("changedFields", () => {
    it("names only what differs; a missing value equals an empty one", () => {
        const summary = { ...summarize([]), threadMailboxNames: [] };
        // The assignment is new: a conversation without it always gets it. Missing links equal no links,
        // because the core does not keep an empty list.
        expect(changedFields({ _hid: "Content__email__mailThread.1" }, summary)).toEqual({ threadMailCount: 0, threadAssignment: "none" });
        expect(changedFields({ _hid: "Content__email__mailThread.1", threadMailCount: 0, threadLinks: [], threadAssignment: "none", threadMailboxes: [{ _hid: "Content__email__mailbox.sales" }], threadMailboxNames: ["Sales"] }, summary))
            .toEqual({ threadMailboxes: [], threadMailboxNames: [] });
    });

    it("compares the links by hid and in their order", () => {
        const order = "Content__ordermanagement__order.6af576669590a6b0161fe75e";
        const customer = "Content__masterdata__customer.6af576663e77cad6b7993348";
        const summary = { ...summarize([]), threadMailboxNames: [], threadLinks: [order, customer] };
        const current = { _hid: "Content__email__mailThread.1", threadMailCount: 0, threadAssignment: "none" };
        expect(changedFields({ ...current, threadLinks: [{ _hid: order }, customer] }, summary)).toEqual({});
        expect(changedFields({ ...current, threadLinks: [customer, order] }, summary)).toEqual({ threadLinks: [order, customer] });
        expect(changedFields({ ...current, threadLinks: [order] }, summary)).toEqual({ threadLinks: [order, customer] });
        expect(changedFields({ ...current, threadLinks: [order, customer] }, { ...summary, threadLinks: [] })).toEqual({ threadLinks: [] });
    });
});

describe("ThreadSummaries", () => {
    it("writes only the changed fields, without a version and in the conversation's tenant", async () => {
        const herp = new SummaryHerp();
        const tenant = herp.herp.add("tenants", { tenantName: "Druckerei A" }, undefined, "system");
        const thread = herp.thread(tenant, { threadLastFrom: "kunde@example.org", threadLastFromName: "Max Kunde", threadLastDirection: "in", threadMailboxes: [] });
        herp.mail(thread, { mailMessageId: "<a@example.org>", mailText: "Please send an offer." }, tenant);
        const summaries = new ThreadSummaries(herp.content);

        expect((await summaries.recompute(thread, tenant)).outcome).toBe("changed");
        expect(herp.updates).toEqual([{ hid: thread, values: { threadSnippet: "Please send an offer.", threadMailCount: 1, threadAssignment: "open" }, options: { tenant, skipVersion: true } }]);

        expect((await summaries.recompute(thread, tenant)).outcome).toBe("unchanged");
        expect(herp.updates).toHaveLength(1);
    });

    it("pages through the mails of a long conversation", async () => {
        const herp = new SummaryHerp();
        const thread = herp.thread();
        for (let index = 0; index < 230; index++) herp.mail(thread, { mailMessageId: `<${index}@example.org>` });

        const result = await new ThreadSummaries(herp.content).recompute(thread, null);

        expect(result.mails).toHaveLength(230);
        expect(herp.values(thread).threadMailCount).toBe(230);
        expect(herp.lists.filter((list) => list.entity === "mail").map((list) => list.skip)).toEqual([0, 100, 200]);
    });

    it("passes over a conversation that is gone", async () => {
        const herp = new SummaryHerp();
        expect(await new ThreadSummaries(herp.content).recompute(GONE_THREAD, null)).toEqual({ outcome: "missing", mails: [] });
        expect(herp.updateAttempts).toBe(0);
    });

    it("writes the mailbox names in the mailboxes' order, a nameless one by its address, and nothing else of a mailbox", async () => {
        const herp = new SummaryHerp();
        const tenant = herp.herp.add("tenants", { tenantName: "Druckerei A" }, undefined, "system");
        const sales = herp.mailbox({ mailboxName: "", mailboxAddress: "Verkauf@His-Print.de" }, tenant);
        const office = herp.mailbox({ mailboxName: "Office", mailboxAddress: "office@his-print.de" }, tenant);
        const thread = herp.thread(tenant);
        herp.mail(thread, { mailMessageId: "<b@example.org>", mailMailbox: office, mailDate: "2026-11-02T11:00:00.000Z" }, tenant);
        herp.mail(thread, { mailMessageId: "<a@example.org>", mailMailbox: sales, mailDate: "2026-11-02T09:00:00.000Z" }, tenant);

        await new ThreadSummaries(herp.content).recompute(thread, tenant);

        expect(herp.updates).toEqual([{
            hid: thread,
            values: {
                threadLastFrom: "kunde@example.org",
                threadLastFromName: "Max Kunde",
                threadLastDirection: "in",
                threadSnippet: "Hello",
                threadMailCount: 2,
                threadMailboxes: [sales, office],
                threadMailboxNames: ["verkauf@his-print.de", "Office"],
                threadAssignment: "open",
            },
            options: { tenant, skipVersion: true },
        }]);
        expect(herp.reads.filter((read) => read.hid === sales || read.hid === office).every((read) => read.tenant === tenant)).toBe(true);
        const written = JSON.stringify(herp.herp.writes);
        for (const secret of ["imap-secret-password", "imap.his-print.de", "imap-login-user"]) expect(written).not.toContain(secret);
    });

    it("writes the new name once a mailbox was renamed", async () => {
        const herp = new SummaryHerp();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const thread = herp.thread();
        herp.mail(thread, { mailMailbox: sales });
        const summaries = new ThreadSummaries(herp.content);
        await summaries.recompute(thread, null);
        expect(herp.values(thread).threadMailboxNames).toEqual(["Sales"]);

        await herp.herp.content.updateRaw(sales, { mailboxName: "Sales team" });

        expect((await summaries.recompute(thread, null)).outcome).toBe("changed");
        expect(herp.updates.at(-1)?.values).toEqual({ threadMailboxNames: ["Sales team"] });
    });

    it("leaves out a mailbox that is gone or removed, and keeps its reference", async () => {
        const herp = new SummaryHerp();
        const gone = "Content__email__mailbox.6ae9eb2e3c297dfd2913d9d7";
        const removed = herp.mailbox({ mailboxName: "Old" });
        const office = herp.mailbox({ mailboxName: "Office" });
        herp.softDelete(removed);
        const thread = herp.thread();
        herp.mail(thread, { mailMessageId: "<a@example.org>", mailMailbox: gone, mailDate: "2026-11-02T08:00:00.000Z" });
        herp.mail(thread, { mailMessageId: "<b@example.org>", mailMailbox: removed, mailDate: "2026-11-02T09:00:00.000Z" });
        herp.mail(thread, { mailMessageId: "<c@example.org>", mailMailbox: office, mailDate: "2026-11-02T10:00:00.000Z" });

        expect((await new ThreadSummaries(herp.content).recompute(thread, null)).outcome).toBe("changed");

        expect(herp.values(thread)).toMatchObject({ threadMailboxes: [gone, removed, office], threadMailboxNames: ["Office"] });
    });

    it("reads each of a conversation's mailboxes once per recompute, however many mails are in it, and again in the next one", async () => {
        const herp = new SummaryHerp();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const thread = herp.thread();
        for (let index = 0; index < 5; index++) herp.mail(thread, { mailMessageId: `<${index}@example.org>`, mailMailbox: sales });
        const summaries = new ThreadSummaries(herp.content);

        await summaries.recompute(thread, null);
        expect(herp.readsOf(sales)).toBe(1);

        await summaries.recompute(thread, null);
        expect(herp.readsOf(sales)).toBe(2);
    });

    it("reads a mailbox again after a failed read", async () => {
        const herp = new SummaryHerp();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const names = new MailboxNames(herp.content);
        herp.refusedReads.set(sales, 503);

        await expect(names.nameOf(sales, null)).rejects.toThrow(/503/);

        herp.refusedReads.delete(sales);
        expect(await names.nameOf(sales, null)).toBe("Sales");
        expect(await names.nameOf(sales, null)).toBe("Sales");
        expect(herp.readsOf(sales)).toBe(2);
    });

    it("tells a refused mailbox read as a refused read and writes nothing", async () => {
        const herp = new SummaryHerp();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const thread = herp.thread();
        herp.mail(thread, { mailMailbox: sales });
        herp.refusedReads.set(sales, 403);

        const failure = new ThreadSummaries(herp.content).recompute(thread, null);

        await expect(failure).rejects.toBeInstanceOf(SummaryRefusedError);
        await expect(failure).rejects.toMatchObject({ operation: "read", record: thread });
        await expect(failure).rejects.toThrow(/Reading a mailbox for its name was refused/);
        expect(herp.updateAttempts).toBe(0);
    });

    it("writes the links and the assignment from the mails and drops those of a removed mail", async () => {
        const herp = new SummaryHerp();
        const order = "Content__ordermanagement__order.6af576669590a6b0161fe75e";
        const thread = herp.thread();
        herp.mail(thread, { mailMessageId: "<a@example.org>", mailDate: "2026-11-02T09:00:00.000Z" });
        const linked = herp.mail(thread, { mailMessageId: "<b@example.org>", mailLinks: [order], mailAssignment: "assigned", mailDate: "2026-11-02T10:00:00.000Z" });
        const summaries = new ThreadSummaries(herp.content);

        await summaries.recompute(thread, null);
        expect(herp.values(thread)).toMatchObject({ threadLinks: [order], threadAssignment: "assigned" });

        herp.softDelete(linked);
        expect((await summaries.recompute(thread, null)).outcome).toBe("changed");

        expect(herp.updates.at(-1)?.values).toEqual({ threadMailCount: 1, threadLinks: [], threadAssignment: "open" });
    });

    it("never writes the category or the assignees a person or a workflow set", async () => {
        const herp = new SummaryHerp();
        const user = "Content__system__users.6ae9eb2ec4015d7b49b1f0ae";
        const thread = herp.thread(undefined, { threadCategory: "offer", threadAssignees: [user] });
        herp.mail(thread, { mailLinks: ["Content__ordermanagement__order.6af576669590a6b0161fe75e"] });
        const summaries = new ThreadSummaries(herp.content);

        expect((await summaries.recompute(thread, null)).outcome).toBe("changed");

        for (const update of herp.updates) {
            expect(update.values).not.toHaveProperty("threadCategory");
            expect(update.values).not.toHaveProperty("threadAssignees");
        }
        expect(herp.values(thread)).toMatchObject({ threadCategory: "offer", threadAssignees: [user] });
    });

    it("tells a refused write as the permission the app lacks", async () => {
        const herp = new SummaryHerp();
        const thread = herp.thread();
        herp.mail(thread);
        herp.refuseUpdates = 403;

        const failure = new ThreadSummaries(herp.content).recompute(thread, null);

        await expect(failure).rejects.toBeInstanceOf(SummaryRefusedError);
        await expect(failure).rejects.toThrow(/Special__content__skipVersion/);
    });
});

function serviceSetup() {
    jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate", "clearImmediate"] });
    const herp = new SummaryHerp();
    const socket = new FakeSocket();
    const log = new RecordingLog();
    const service = new ThreadSummaryService({ summaries: new ThreadSummaries(herp.content), events: () => socket, log });
    running.push(service);
    service.start();
    return { herp, socket, log, service };
}

describe("ThreadSummaryService", () => {
    it("recomputes a conversation once for a burst of mail events", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        await turns();
        for (let index = 0; index < 5; index++) {
            socket.log("create", herp.mail(thread, { mailMessageId: `<${index}@example.org>` }));
            await advance(300);
        }
        expect(herp.updateAttempts).toBe(0);

        await advance(1_500);

        expect(herp.updates).toHaveLength(1);
        expect(herp.values(thread).threadMailCount).toBe(5);
    });

    it("recomputes at the latest after the max wait while events keep coming", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        const mail = herp.mail(thread);
        socket.log("create", mail);
        await turns();
        for (let second = 0; second < 11; second++) {
            socket.log("update", mail);
            await advance(1_000);
        }
        expect(herp.updates).toHaveLength(1);
    });

    it("recomputes the conversation a mail left and the one it moved to", async () => {
        const { herp, socket } = serviceSetup();
        const first = herp.thread();
        const second = herp.thread();
        const moving = herp.mail(first, { mailMessageId: "<a@example.org>" });
        herp.mail(first, { mailMessageId: "<b@example.org>" });
        herp.mail(second, { mailMessageId: "<c@example.org>" });
        socket.log("create", moving);
        await advance(1_500);
        expect(herp.values(first).threadMailCount).toBe(2);

        await herp.move(moving, second);
        socket.log("update", moving);
        await advance(1_500);
        await advance(1_500);

        expect(herp.values(first).threadMailCount).toBe(1);
        expect(herp.values(second).threadMailCount).toBe(2);
    });

    it("recomputes the conversation of a removed mail it never saw", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread(undefined, { threadMailCount: 2 });
        const removed = herp.mail(thread, { mailMessageId: "<a@example.org>", mailText: "Spam", mailDate: "2026-11-02T12:00:00.000Z" });
        herp.mail(thread, { mailMessageId: "<b@example.org>" });
        await turns();

        herp.softDelete(removed);
        socket.log("delete", removed);
        await advance(1_500);

        expect(herp.values(thread)).toMatchObject({ threadMailCount: 1, threadSnippet: "Hello" });
    });

    it("reads a mailbox once for a burst over several conversations, and again in the next burst", async () => {
        const { herp, socket } = serviceSetup();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const first = herp.thread();
        const second = herp.thread();
        const firstMail = herp.mail(first, { mailMailbox: sales });
        await turns();
        socket.log("create", firstMail);
        socket.log("create", herp.mail(second, { mailMailbox: sales }));
        await advance(1_500);
        expect(herp.values(first).threadMailboxNames).toEqual(["Sales"]);
        expect(herp.values(second).threadMailboxNames).toEqual(["Sales"]);
        expect(herp.readsOf(sales)).toBe(1);

        await herp.herp.content.updateRaw(sales, { mailboxName: "Sales team" });
        socket.log("update", firstMail);
        await advance(1_500);

        expect(herp.readsOf(sales)).toBe(2);
        expect(herp.values(first).threadMailboxNames).toEqual(["Sales team"]);
    });

    it("reads the mailboxes again after the max wait while the events never pause", async () => {
        const { herp, socket } = serviceSetup();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const first = herp.thread();
        const second = herp.thread();
        const mails = [herp.mail(first, { mailMailbox: sales }), herp.mail(second, { mailMailbox: sales })];
        await turns();
        // One of the two conversations always waits for its recompute: the burst never ends.
        for (let tick = 0; tick < 30; tick++) {
            if (tick === 5) await herp.herp.content.updateRaw(sales, { mailboxName: "Sales team" });
            socket.log("update", mails[tick % 2] ?? "");
            await advance(1_000);
        }

        expect(herp.values(first).threadMailboxNames).toEqual(["Sales team"]);
        expect(herp.values(second).threadMailboxNames).toEqual(["Sales team"]);
        // Still a cache: about once per max wait, not once per recompute.
        expect(herp.readsOf(sales)).toBeLessThanOrEqual(4);
    });

    it("passes over the conversation of a mail that is gone, quietly", async () => {
        const { herp, socket, log } = serviceSetup();
        socket.log("update", herp.mail(GONE_THREAD));
        await advance(1_500);

        expect(herp.updateAttempts).toBe(0);
        expect(log.errors).toEqual([]);
        expect(console.warn).not.toHaveBeenCalled();
    });

    it("tells a refused write once in the system log and does not try it again", async () => {
        const { herp, socket, log } = serviceSetup();
        const first = herp.thread();
        const second = herp.thread();
        herp.refuseUpdates = 403;
        socket.log("create", herp.mail(first));
        socket.log("create", herp.mail(second));
        await advance(1_500);
        await advance(10 * 60_000);

        expect(herp.updateAttempts).toBe(2);
        expect(log.errors.map((entry) => entry.details).sort()).toEqual([`Conversation ${first}`, `Conversation ${second}`].sort());
        expect(log.errors[0]?.message).toMatch(/lacks the permission .*Special__content__skipVersion/);
        expect(log.posted).toHaveLength(1);
    });

    it("keeps the refused write told while recomputes that write nothing run in between", async () => {
        const { herp, socket, log } = serviceSetup();
        const settled = herp.thread(undefined, {
            threadLastFrom: "kunde@example.org", threadLastFromName: "Max Kunde", threadLastDirection: "in", threadSnippet: "Hello", threadMailCount: 1, threadMailboxes: [], threadAssignment: "open",
        });
        const settledMail = herp.mail(settled);
        herp.refuseUpdates = 403;
        socket.log("create", herp.mail(herp.thread()));
        await advance(1_500);
        socket.log("update", settledMail);
        await advance(1_500);
        socket.log("create", herp.mail(herp.thread()));
        await advance(1_500);

        expect(log.errors).toHaveLength(2);
        expect(log.posted).toHaveLength(1);
    });

    it("tries a failed recompute again after a pause", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        herp.refuseUpdates = 503;
        socket.log("create", herp.mail(thread));
        await advance(1_500);
        expect(herp.updateAttempts).toBe(1);

        herp.refuseUpdates = undefined;
        await advance(10_000);

        expect(herp.updateAttempts).toBe(2);
        expect(herp.values(thread).threadMailCount).toBe(1);
    });

    it("catches up on the mails written while the socket was away", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        socket.connect();
        await advance(60_000);

        herp.mail(thread, { updatedAt: new Date(Date.now()).toISOString() });
        socket.connect();
        await advance(1_500);

        expect(herp.values(thread).threadMailCount).toBe(1);
    });

    it("catches up on the first connect on the mails written before it", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        await turns();

        // Written after the start's own catch-up, before the socket heard anything.
        herp.mail(thread, { updatedAt: new Date(Date.now()).toISOString() });
        socket.connect();
        await advance(1_500);

        expect(herp.values(thread).threadMailCount).toBe(1);
    });

    it("ignores the events of other records", async () => {
        const { herp, socket } = serviceSetup();
        const thread = herp.thread();
        await turns();
        const listed = herp.lists.length;
        socket.log("update", thread);
        socket.log("update", herp.herp.add("mailbox", { mailboxKey: "sales" }));
        await advance(1_500);
        expect(herp.lists).toHaveLength(listed);
        expect(herp.updateAttempts).toBe(0);
    });

    it("stops listening on stop", async () => {
        const { socket, service } = serviceSetup();
        await service.stop();
        expect(socket.disconnected).toBe(true);
    });
});

describe("Recompute conversations", () => {
    it("walks every conversation of every tenant and tells how many were checked and changed", async () => {
        const herp = new SummaryHerp();
        const tenantA = herp.herp.add("tenants", { tenantName: "Druckerei A" }, undefined, "system");
        const tenantB = herp.herp.add("tenants", { tenantName: "Druckerei B" }, undefined, "system");
        const outdated = herp.thread(tenantA);
        herp.mail(outdated, {}, tenantA);
        const current = herp.thread(tenantA, {
            threadLastFrom: "kunde@example.org", threadLastFromName: "Max Kunde", threadLastDirection: "in", threadSnippet: "Hello", threadMailCount: 1, threadMailboxes: [], threadAssignment: "open",
        });
        herp.mail(current, {}, tenantA);
        const other = herp.thread(tenantB);
        herp.mail(other, { mailFrom: "office@example.com" }, tenantB);
        const service = new ThreadSummaryService({ summaries: new ThreadSummaries(herp.content), events: () => new FakeSocket(), log: new RecordingLog() });
        running.push(service);

        expect(service.recomputeAll().running).toBe(true);
        while (service.status().running) await turns(1);

        expect(service.status()).toMatchObject({ running: false, tenants: 2, threads: 3, checked: 3, changed: 2, failed: 0 });
        expect(recomputeResponse(service.status()).done).toBe(true);
        expect(herp.updates.map((update) => [update.hid, update.options?.tenant]).sort()).toEqual([[outdated, tenantA], [other, tenantB]].sort());
        expect(herp.values(other).threadLastFrom).toBe("office@example.com");
    });

    it("fills the links and the assignment in on conversations from before them", async () => {
        const herp = new SummaryHerp();
        const order = "Content__ordermanagement__order.6af576669590a6b0161fe75e";
        const before = {
            threadLastFrom: "kunde@example.org", threadLastFromName: "Max Kunde", threadLastDirection: "in", threadSnippet: "Hello", threadMailCount: 1, threadMailboxes: [],
        };
        const linked = herp.oldThread(before);
        herp.mail(linked, { mailLinks: [order], mailAssignment: "assigned" });
        const open = herp.oldThread(before);
        herp.mail(open);
        const service = new ThreadSummaryService({ summaries: new ThreadSummaries(herp.content), events: () => new FakeSocket(), log: new RecordingLog() });
        running.push(service);

        service.recomputeAll();
        while (service.status().running) await turns(1);

        expect(service.status()).toMatchObject({ threads: 2, checked: 2, changed: 2 });
        expect(herp.updates.find((update) => update.hid === linked)?.values).toEqual({ threadLinks: [order], threadAssignment: "assigned" });
        // No links stay unwritten: the core does not keep an empty list anyway.
        expect(herp.updates.find((update) => update.hid === open)?.values).toEqual({ threadAssignment: "open" });
    });

    it("reads each mailbox once in a run", async () => {
        const herp = new SummaryHerp();
        const sales = herp.mailbox({ mailboxName: "Sales" });
        const office = herp.mailbox({ mailboxName: "Office" });
        for (let index = 0; index < 6; index++) herp.mail(herp.thread(), { mailMailbox: index % 2 === 0 ? sales : office });
        const service = new ThreadSummaryService({ summaries: new ThreadSummaries(herp.content), events: () => new FakeSocket(), log: new RecordingLog() });
        running.push(service);

        service.recomputeAll();
        while (service.status().running) await turns(1);

        expect(service.status()).toMatchObject({ threads: 6, checked: 6, changed: 6 });
        expect([herp.readsOf(sales), herp.readsOf(office)]).toEqual([1, 1]);
    });

    it("ends a run on a refused write and says why", async () => {
        const herp = new SummaryHerp();
        for (let index = 0; index < 10; index++) herp.mail(herp.thread());
        herp.refuseUpdates = 403;
        const service = new ThreadSummaryService({ summaries: new ThreadSummaries(herp.content), events: () => new FakeSocket(), log: new RecordingLog(), options: { concurrency: 1 } });
        running.push(service);

        service.recomputeAll();
        while (service.status().running) await turns(1);

        expect(herp.updateAttempts).toBe(1);
        expect(service.status()).toMatchObject({ tenants: 1, threads: 10, checked: 0, failed: 1 });
        expect(service.status().error).toMatch(/lacks the permission/);
    });
});
