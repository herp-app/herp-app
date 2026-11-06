import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailRecord } from "../mails/herpSource.js";
import { BUNDLE, readMailRecord, statusOf } from "../mails/herpSource.js";
import { ownText } from "../receive/ownText.js";

/**
 * @file The summary a conversation shows in lists — who wrote last, which way,
 * the first words of it, how many mails, in which mailboxes — worked out from
 * the conversation's mails and written onto the `mailThread` record. Only the
 * mails that really went out or came in count: a send that failed or is still
 * under way is no part of the conversation yet, and the same mail stored in
 * two mailboxes (one Message-ID) counts once. Only the fields that changed are
 * written, without a version: the summary restates the mails, it is no edit
 * anyone wants in the conversation's history.
 *
 * The mailboxes are written twice: by reference (for filters) and by name as
 * text, which the card shows without loading a mailbox record into the browser
 * (it holds the IMAP login, and a viewer who may not read mailboxes would see
 * only its hid). The names are
 * read from the mailbox records — of everything there only the name, else the
 * address, is taken and kept, once per run (a recompute, a run of the task, a
 * burst of events), and a mailbox that is gone is left out.
 *
 * Reads and writes go to the tenant named, with the app's own rights; nothing
 * here reads a send account.
 */

/** A tenant by hid; `null` is the installation's default tenant. */
export type Tenant = string | null;

interface ITenantOptions {
    tenant?: string | null;
}

/** The slices of herp-connect's content client the summaries need (mockable in specs). */
export interface IThreadContentClient {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString, options?: ITenantOptions): Promise<T>;
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: ITenantOptions): Promise<IListResponse<T>>;
    updateRaw<T extends IValues>(id: string, content: Partial<T>, options?: ITenantOptions & { skipVersion?: boolean }): Promise<T>;
}

/** The summary fields of a conversation (see config/fields/mailThread/). */
export interface IThreadSummary {
    /** The address the latest mail came from, lower-cased. */
    threadLastFrom: string;
    threadLastFromName: string;
    threadLastDirection: "in" | "out" | null;
    /** The latest mail's own text on one line, cut to SNIPPET_MAX. */
    threadSnippet: string;
    /** Distinct mails: one per Message-ID, a mail without one counts on its own. */
    threadMailCount: number;
    /** The mailboxes the mails are in, by hid, in the order they joined. */
    threadMailboxes: string[];
    /**
     * Their names as text, in the same order: a mailbox without a name by its address, one that is
     * gone left out. Nothing else of a mailbox is ever written.
     */
    threadMailboxNames: string[];
}

/** What the mails alone tell: the summary without the mailbox names, which are read from the mailboxes. */
export type IMailsSummary = Omit<IThreadSummary, "threadMailboxNames">;

/** Where a mail is: its hid and its conversation. */
export interface IMailPlace {
    hid: string;
    thread?: string;
    /** Removed: the core keeps the record, readable by its hid, but it is no part of the conversation any more. */
    deleted?: boolean;
}

/** What recomputing one conversation found. */
export interface IRecomputeResult {
    /** `missing`: the conversation is gone (folded into another one) — nothing was written. */
    outcome: "changed" | "unchanged" | "missing";
    /** The mails filed under the conversation, by hid — counted or not. */
    mails: string[];
}

/**
 * herp refused the app a read or write the summaries need (403): the app's permissions lack it
 * (`Special__content__skipVersion`, or update on the conversations). Trying again changes nothing
 * until the app is updated.
 */
export class SummaryRefusedError extends Error {
    /**
     * The message names the operation only, so the system log tells it once, not once per record;
     * `operation` tells a refused read from a refused write, which a working write alone clears.
     */
    constructor(message: string, public readonly record: string, public readonly operation: "read" | "write") {
        super(message);
    }
}

export const SNIPPET_MAX = 200;

/** The text a snippet is taken from at most: the own part is at the top, a longer mail adds nothing. */
const SNIPPET_SCAN = 10_000;

/** A snippet is cut at a word boundary when one lies within its last 40 %. */
const WORD_CUT_MIN = Math.floor(SNIPPET_MAX * 0.6);

/** Mails per page: small, a mail carries its whole text. */
const MAIL_PAGE = 100;

/** Conversations and tenants per page (the core caps a page at 500). */
const RECORD_PAGE = 500;

/** Pages walk in creation order: it stays put while records are written during the walk. */
const OLDEST_FIRST = JSON.stringify({ createdAt: 1 });

function stringOf(value: unknown): string {
    return typeof value === "string" ? value : "";
}

/** A reference field's value as a hid — populated or not. */
function hidOf(value: unknown): string | undefined {
    if (typeof value === "string" && value.length > 0) return value;
    if (value && typeof value === "object") {
        const hid = (value as { _hid?: unknown })._hid;
        if (typeof hid === "string" && hid.length > 0) return hid;
    }
    return undefined;
}

function hidsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.map(hidOf).filter((hid): hid is string => hid !== undefined) : [];
}

function stringsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function sameList(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

function timeOf(date: string | undefined): number {
    const time = date ? Date.parse(date) : Number.NaN;
    return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function fieldsFilter(fields: Record<string, Record<string, unknown>>): string {
    return JSON.stringify({ fields });
}

/** Whether a mail is part of the conversation: sent, received — not a failed or pending send. */
function counts(mail: IMailRecord): boolean {
    return mail.status !== "failed" && mail.status !== "sending";
}

/**
 * The first words of a mail: its own text — a sent reply quotes the mail it answers below it, a
 * received one was stored without the quote already — without pictures written into it, on one line,
 * cut to SNIPPET_MAX characters (the "…" included).
 */
export function snippetOf(text: string | undefined): string {
    if (!text) return "";
    const own = ownText(text.length > SNIPPET_SCAN ? text.slice(0, SNIPPET_SCAN) : text) ?? "";
    const line = own.replace(/\s+/g, " ").trim();
    const chars = Array.from(line);
    if (chars.length <= SNIPPET_MAX) return line;
    const room = chars.slice(0, SNIPPET_MAX - 1).join("");
    const space = room.lastIndexOf(" ");
    return `${(space >= WORD_CUT_MIN ? room.slice(0, space) : room).trimEnd()}…`;
}

/** The summary of a conversation's mails; without a counted mail: count 0 and empty values. */
export function summarize(mails: IValues[]): IMailsSummary {
    // Oldest first, ties by hid: the same mails give the same summary in whatever order they were listed.
    const counted = mails.map(readMailRecord).filter(counts)
        .map((mail) => ({ mail, at: timeOf(mail.date) }))
        .sort((a, b) => (a.at === b.at ? a.mail.hid.localeCompare(b.mail.hid) : a.at < b.at ? -1 : 1))
        .map(({ mail }) => mail);
    const messageIds = new Set<string>();
    let withoutId = 0;
    const mailboxes: string[] = [];
    for (const mail of counted) {
        if (mail.messageId) messageIds.add(mail.messageId);
        else withoutId++;
        if (mail.mailbox && !mailboxes.includes(mail.mailbox)) mailboxes.push(mail.mailbox);
    }
    const latest = counted.at(-1);
    return {
        threadLastFrom: stringOf(latest?.values.mailFrom).trim().toLowerCase(),
        threadLastFromName: stringOf(latest?.values.mailFromName).trim(),
        threadLastDirection: latest?.direction ?? null,
        threadSnippet: snippetOf(stringOf(latest?.values.mailText)),
        threadMailCount: messageIds.size + withoutId,
        threadMailboxes: mailboxes,
    };
}

/** The summary fields whose stored value differs; a missing value equals an empty one. */
export function changedFields(current: IValues, next: IThreadSummary): Partial<IThreadSummary> {
    const changes: Partial<IThreadSummary> = {};
    if (stringOf(current.threadLastFrom) !== next.threadLastFrom) changes.threadLastFrom = next.threadLastFrom;
    if (stringOf(current.threadLastFromName) !== next.threadLastFromName) changes.threadLastFromName = next.threadLastFromName;
    const direction = current.threadLastDirection === "in" || current.threadLastDirection === "out" ? current.threadLastDirection : null;
    if (direction !== next.threadLastDirection) changes.threadLastDirection = next.threadLastDirection;
    if (stringOf(current.threadSnippet) !== next.threadSnippet) changes.threadSnippet = next.threadSnippet;
    if (current.threadMailCount !== next.threadMailCount) changes.threadMailCount = next.threadMailCount;
    if (!sameList(hidsOf(current.threadMailboxes), next.threadMailboxes)) changes.threadMailboxes = next.threadMailboxes;
    if (!sameList(stringsOf(current.threadMailboxNames), next.threadMailboxNames)) changes.threadMailboxNames = next.threadMailboxNames;
    return changes;
}

/** The permissions a summary write needs (see manifest.yml). */
const WRITE_PERMISSIONS = "update on Content__email__mailThread and update on Special__content__skipVersion";

/** A 403 told as what it is — naming the permission the app lacks; anything else passes as it came. */
function refusedOr(error: unknown, record: string, what: string, operation: "read" | "write" = "read"): unknown {
    if (statusOf(error) !== 403) return error;
    const permission = operation === "write" ? WRITE_PERMISSIONS : "read on Content__email";
    return new SummaryRefusedError(`${what} was refused (403): the E-Mail app lacks the permission ${permission}. `
        + `Update the app so its permissions are granted again.`, record, operation);
}

/**
 * The names of mailboxes, each read once: one instance serves a run — a recompute, a run of the task,
 * a burst of events. Of a mailbox record only its name, else its address, is kept; a mailbox that is
 * gone (or removed) has none. A failed read is not kept, the next recompute reads again.
 */
export class MailboxNames {
    private readonly _names = new Map<string, Promise<string | undefined>>();

    constructor(private readonly _content: IThreadContentClient) {}

    /** A mailbox's name, read in the tenant named; undefined when it is gone or has neither name nor address. */
    public nameOf(mailbox: string, tenant: Tenant): Promise<string | undefined> {
        const key = `${tenant ?? ""}|${mailbox}`;
        const known = this._names.get(key);
        if (known) return known;
        const name = this._read(mailbox, tenant);
        this._names.set(key, name);
        name.catch(() => {
            if (this._names.get(key) === name) this._names.delete(key);
        });
        return name;
    }

    private async _read(mailbox: string, tenant: Tenant): Promise<string | undefined> {
        let values: IValues;
        try {
            values = await this._content.getRaw<IValues>(mailbox, undefined, { tenant });
        } catch (error) {
            if (statusOf(error) === 404) return undefined;
            throw error;
        }
        if (!values?._hid || values.deleted === true) return undefined;
        const name = stringOf(values.mailboxName).trim() || stringOf(values.mailboxAddress).trim().toLowerCase();
        return name.length > 0 ? name : undefined;
    }
}

export class ThreadSummaries {

    constructor(private readonly _content: IThreadContentClient) {}

    /** A cache of mailbox names for one run; recompute() takes one of its own when given none. */
    public mailboxNames(): MailboxNames {
        return new MailboxNames(this._content);
    }

    /** Every tenant of the installation by hid; the default tenant alone when there are none. */
    public async tenants(): Promise<Tenant[]> {
        const tenants = await this._all("system", "tenants", {}, null, RECORD_PAGE);
        return tenants.length > 0 ? tenants.map((record) => String(record._hid)) : [null];
    }

    /** The conversations of a tenant by hid, oldest first. */
    public async threads(tenant: Tenant): Promise<string[]> {
        const threads = await this._all(BUNDLE, "mailThread", {}, tenant, RECORD_PAGE);
        return threads.map((record) => String(record._hid));
    }

    /** Where a mail is now — a removed one too, which still names the conversation it left; undefined once it is gone. */
    public async placeOf(mail: string, tenant: Tenant): Promise<IMailPlace | undefined> {
        let values: IValues;
        try {
            values = await this._content.getRaw<IValues>(mail, undefined, { tenant });
        } catch (error) {
            if (statusOf(error) === 404) return undefined;
            throw refusedOr(error, mail, "Reading a mail for its conversation");
        }
        if (!values?._hid) return undefined;
        return { hid: String(values._hid), thread: hidOf(values.mailThread), deleted: values.deleted === true };
    }

    /** The mails of a tenant written since `since` (ISO) — to catch up on events the socket missed. */
    public async mailsWrittenSince(since: string, tenant: Tenant): Promise<IMailPlace[]> {
        const mails = await this._all(BUNDLE, "mail", { updatedAt: { $gte: since } }, tenant, MAIL_PAGE);
        return mails.map((values) => ({ hid: String(values._hid), thread: hidOf(values.mailThread) }));
    }

    /**
     * Works out a conversation's summary and writes the fields that changed, without a version. The
     * mails are listed first: which ones are filed under it is worth knowing even when the
     * conversation itself is gone (a fold moved them on and removed it). The mailbox names come from
     * `names`, the run's cache.
     */
    public async recompute(thread: string, tenant: Tenant, names: MailboxNames = this.mailboxNames()): Promise<IRecomputeResult> {
        let mails: IValues[];
        try {
            mails = await this._all(BUNDLE, "mail", { mailThread: { $eq: thread } }, tenant, MAIL_PAGE);
        } catch (error) {
            throw refusedOr(error, thread, "Listing the mails of a conversation");
        }
        const hids = mails.map((values) => String(values._hid));
        let current: IValues;
        try {
            current = await this._content.getRaw<IValues>(thread, undefined, { tenant });
        } catch (error) {
            if (statusOf(error) === 404) return { outcome: "missing", mails: hids };
            throw refusedOr(error, thread, "Reading a conversation");
        }
        if (!current?._hid || current.deleted === true) return { outcome: "missing", mails: hids };
        const fromMails = summarize(mails);
        let mailboxNames: Array<string | undefined>;
        try {
            mailboxNames = await Promise.all(fromMails.threadMailboxes.map((mailbox) => names.nameOf(mailbox, tenant)));
        } catch (error) {
            throw refusedOr(error, thread, "Reading a mailbox for its name");
        }
        const summary: IThreadSummary = { ...fromMails, threadMailboxNames: mailboxNames.filter((name): name is string => name !== undefined) };
        const changes = changedFields(current, summary);
        if (Object.keys(changes).length === 0) return { outcome: "unchanged", mails: hids };
        try {
            await this._content.updateRaw<IValues>(thread, changes, { tenant, skipVersion: true });
        } catch (error) {
            // Removed between the read and the write: as gone as before the read.
            if (statusOf(error) === 404) return { outcome: "missing", mails: hids };
            throw refusedOr(error, thread, "Writing a conversation summary", "write");
        }
        return { outcome: "changed", mails: hids };
    }


    /** Every record of a filter, page by page. */
    private async _all(bundle: string, entity: string, fields: Record<string, Record<string, unknown>>, tenant: Tenant, page: number): Promise<IValues[]> {
        const all: IValues[] = [];
        const filter = Object.keys(fields).length > 0 ? { filter: fieldsFilter(fields) } : {};
        for (let skip = 0; ; skip += page) {
            const found = await this._content.listRaw<IValues>(bundle, entity, { ...filter, sort: OLDEST_FIRST, limit: page, skip }, { tenant });
            all.push(...found.data);
            // `length` is the total the filter matches; a short page is the last one either way.
            if (found.data.length < page || skip + found.data.length >= found.length) return all;
        }
    }
}
