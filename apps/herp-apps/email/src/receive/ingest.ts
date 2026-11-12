import type { HerpMailSource, IFieldValues, IMailbox, IMailRecord } from "../mails/herpSource.js";
import type { IParsedMail } from "./parseMail.js";
import { currentTenant } from "herp-connect";
import { normalizeSubject } from "../mails/headers.js";
import { imapKeyOf, imapPlace } from "../imap/imapKey.js";
import { attachmentNames } from "./parseMail.js";
import { ownText } from "./ownText.js";

/**
 * @file Stores a mail read from a mailbox's server: once per mailbox, in the
 * conversation it belongs to, with its place on the server. Generic mail
 * logic only — which customer or order a mail is about is a workflow's
 * business afterwards (the mail arrives `open`).
 *
 * Identity: a place on the server (mailbox, folder, UIDVALIDITY, UID) is
 * stored once — the unique `mailImapKey` holds even when two processes sync
 * at the same time. Within a mailbox the Message-ID is the mail: a herp-sent
 * mail found in the Sent folder, or a mail the server renumbered, only gets
 * its new place. The same mail in another mailbox is a record of its own in
 * the same conversation.
 *
 * Threading (RFC 5322 §3.6.4): the parent is the mail of In-Reply-To, else of
 * References from the newest; the conversation is the parent's, else a new
 * one. A reply that came before its parent is linked when the parent arrives,
 * and its conversation is folded into the parent's. A conversation that was
 * removed (soft delete) takes no mails: the mail starts a new one and keeps
 * its parent.
 *
 * The stores of a tenant run one after the other. Other work can join this
 * queue with exclusive(): the cleanup checks and removes a conversation there,
 * so no mail joins or leaves it in between.
 *
 * Tags: the mail's user keywords on the server, when the reader hands them
 * over, go into `mailTags` of a new mail (later changes are the keyword pass's
 * business, see keywordSync). They are term keys of a vocabulary, found only
 * when the mail is written (`tagsOf`, see tagVocabulary): a mail that is kept
 * or skipped adds no terms. When they cannot be found the mail is stored
 * without tags. A mailbox that imports only some mails reads
 * the Sent folder with `onlyKnownConversation`: a sent mail then comes in only
 * when herp has its copy or the mail it answers — the same lookups as threading.
 *
 * When two conversations turn out to be one, the kept one takes over the
 * category and the assignees people set on the one that goes away.
 *
 * Body: only the mail's own text — the history it quotes is left out (ownText),
 * the conversation holds those mails; a mail that came as html alone brings
 * the text of its html (parseMail). The html part is not kept: herp shows the
 * text, and the whole message stays on the mail server.
 */

/** Where a mail lives on the server, and which way it went. */
export interface IMailPlace {
    mailbox: IMailbox;
    folder: string;
    uidValidity: string;
    uid: number;
    /** The inbox holds mail that came in, the Sent folder mail that went out. */
    direction: "in" | "out";
}

/**
 * What storing a mail did. "skipped": it was asked to come in only into a conversation herp has,
 * and herp has none for it.
 */
export type IngestOutcome = "created" | "placed" | "kept" | "skipped";

/** How a mail is stored. */
export interface IIngestOptions {
    /** The mail's tags (term keys) on the server; written to a new mail and to one found again. */
    tags?: string[];
    /**
     * Finds the mail's tags when it is written, in place of `tags`; undefined when they cannot be
     * found, and the mail is written without them.
     */
    tagsOf?: () => Promise<string[] | undefined>;
    /** Store the mail only when herp has a copy of it or the mail it answers; else it is skipped. */
    onlyKnownConversation?: boolean;
}

/** Message-IDs a parent is looked for among: In-Reply-To and the newest References. A longer chain adds
 *  nothing a nearer ancestor does not, and an endless one is a mail built to stall the lookup. */
const MAX_ANCESTORS = 20;

/** Pages of mails a fold moves at most — a guard, far above any conversation. */
const FOLD_ROUNDS = 1000;

/** Text kept per body; a longer one is cut — the full mail stays on the server. */
const MAX_BODY = 2_000_000;

function cut(value: string | undefined): string | undefined {
    if (value === undefined) return undefined;
    return value.length > MAX_BODY ? `${value.slice(0, MAX_BODY)}\n[…]` : value;
}

/** The body a mail record keeps of a mail's text: its own part, cut to MAX_BODY. */
export function storedText(text: string | undefined): string | undefined {
    return cut(ownText(text));
}

/**
 * A write the unique index of `mailImapKey` refused: another process stored this place a moment
 * earlier. Only that one — a refusal over any other field is a real failure, not a mail already in.
 */
function isDuplicate(error: unknown): boolean {
    const response = (error as { response?: { status?: unknown; data?: unknown } } | undefined)?.response;
    const body = response?.data as { message?: unknown } | undefined;
    const said = typeof body?.message === "string" ? body.message : error instanceof Error ? error.message : "";
    if (response?.status !== 409 && !/must be unique/.test(said)) return false;
    return said.includes("mailImapKey") || !/must be unique/.test(said);
}

/** The earliest and latest of some ISO dates. */
function span(dates: Array<string | undefined>): { first?: string; last?: string } {
    const known = dates.filter((date): date is string => date !== undefined).sort();
    return { first: known[0], last: known[known.length - 1] };
}

/** The `mailTags` a write sets: nothing when the tags are not known. */
async function tagValues(options: IIngestOptions): Promise<IFieldValues> {
    const tags = options.tagsOf ? await options.tagsOf() : options.tags;
    return tags ? { mailTags: tags } : {};
}

/** A stored mail that is this place's mail found again: a herp-sent mail without a place yet, or the
 *  same folder renumbered by the server — in the same direction (a mail to oneself is one each way). */
function foundAgain(copy: IMailRecord, place: IMailPlace): boolean {
    if (copy.direction !== undefined && copy.direction !== place.direction) return false;
    if (!copy.imapKey) return true;
    return copy.values.mailImapFolder === place.folder && copy.values.mailImapUidValidity !== place.uidValidity;
}

export class MailIngest {

    /** Stores of a tenant run one after the other: one mail to two of our mailboxes, read at the same
     *  moment by both watchers, must find the first copy instead of starting a second conversation. */
    private readonly _queues = new Map<string, Promise<unknown>>();

    constructor(private readonly _source: HerpMailSource) {}

    /** Stores one mail of a mailbox's server; runs in the mailbox's tenant. */
    public ingest(place: IMailPlace, mail: IParsedMail, options: IIngestOptions = {}): Promise<IngestOutcome> {
        return this.exclusive(() => this._ingest(place, mail, options));
    }

    /**
     * Runs some work in the queue of the current tenant: it waits for the stores before it, and
     * the stores after it wait for it. The cleanup checks and removes a conversation this way, so
     * no mail joins or leaves the conversation in between.
     */
    public exclusive<T>(work: () => Promise<T>): Promise<T> {
        const tenant = currentTenant() ?? "";
        const previous = this._queues.get(tenant) ?? Promise.resolve();
        const next = previous.then(work, work);
        const settled = next.catch(() => undefined);
        this._queues.set(tenant, settled);
        void settled.then(() => { if (this._queues.get(tenant) === settled) this._queues.delete(tenant); });
        return next;
    }


    private async _ingest(place: IMailPlace, mail: IParsedMail, options: IIngestOptions): Promise<IngestOutcome> {
        const { mailbox } = place;
        const key = imapKeyOf(mailbox.hid, place.folder, place.uidValidity, place.uid);
        const stored = await this._source.mailByImapKey(key);
        if (stored) {
            // Stored by an earlier run that may have stopped before it linked the replies waiting
            // for this mail: that part is done again, it changes nothing when it already happened.
            if (stored.messageId && stored.thread) await this._adoptReplies(stored.messageId, stored.hid, stored.thread);
            return "kept";
        }

        const copies = mail.messageId ? await this._source.mailsByMessageIds([mail.messageId]) : [];
        // The same mail found again in this mailbox: herp sent it and its copy turned up in the Sent
        // folder (the record has no place yet), or the server renumbered the folder (same folder, new
        // UIDVALIDITY). It keeps its record and learns where it is now. Anything else under a known
        // Message-ID is another mail — a sender reusing ids, or one forging them — and gets a record of
        // its own: it never takes over the place, and so the attachments, of the mail stored first.
        const own = copies.find((copy) => copy.mailbox === mailbox.hid && foundAgain(copy, place));
        if (own) {
            const tags = await tagValues(options);
            await this._source.updateMail(own.hid, { ...imapPlace(mailbox.hid, place.folder, place.uidValidity, place.uid), ...tags });
            return "placed";
        }

        // A copy already stored — in another mailbox (one mail to two of ours), or an earlier mail
        // under the same Message-ID here — sits in its conversation; this one joins it.
        const copy = copies[0];
        const parent = copy?.parent ? undefined : await this._parentOf(mail);
        // Nothing of its conversation in herp: a mail the rule leaves out stays out.
        if (options.onlyKnownConversation && !copy && !parent) return "skipped";
        const date = (mail.date ?? new Date()).toISOString();
        const tags = await tagValues(options);
        let started: string | undefined;
        const thread = await this._joinable([copy?.thread, parent?.thread]) ?? (started = await this._source.createThread({
            threadSubject: normalizeSubject(mail.subject ?? ""),
            threadFirstDate: date,
            threadLastDate: date,
        }));

        const record: IFieldValues = {
            mailMessageId: mail.messageId,
            mailInReplyTo: mail.inReplyTo,
            mailReferences: mail.references,
            mailFrom: mail.from?.address,
            mailFromName: mail.from?.name,
            mailReplyTo: mail.replyTo,
            mailTo: mail.to,
            mailCc: mail.cc,
            mailBcc: mail.bcc,
            mailSubject: mail.subject,
            mailDate: date,
            mailDirection: place.direction,
            mailMailbox: mailbox.hid,
            mailText: storedText(mail.text),
            mailAttachmentNames: attachmentNames(mail.attachments),
            mailParent: copy?.parent ?? parent?.hid,
            mailThread: thread,
            // An incoming mail still has to be assigned; one that went out was written by us.
            mailAssignment: place.direction === "in" ? "open" : "none",
            ...(place.direction === "out" ? { mailStatus: "sent" } : {}),
            ...imapPlace(mailbox.hid, place.folder, place.uidValidity, place.uid),
            ...tags,
        };
        let created: string;
        try {
            created = await this._source.createMail(record);
        } catch (e) {
            // The conversation started for this mail stays empty: another process stored the mail in
            // one of its own, or the store failed and the next run starts afresh.
            if (started) await this._source.deleteThread(started).catch(() => undefined);
            if (!isDuplicate(e)) throw e;
            return "kept";
        }

        await this._widen(thread, [date]);
        let home = thread;
        if (mail.messageId) {
            home = await this._oneConversation(mail.messageId, thread);
            await this._adoptReplies(mail.messageId, created, home);
        }
        return "created";
    }


    /**
     * The copies of one mail share one conversation. Within this process the stores of a tenant run
     * one after the other; two processes (the old and the new container of an app update) can still
     * each start one. Both then fold into the same one — the smallest hid — so they agree.
     */
    private async _oneConversation(messageId: string, thread: string): Promise<string> {
        const threads = new Set((await this._source.mailsByMessageIds([messageId])).map((copy) => copy.thread).filter((hid): hid is string => hid !== undefined));
        threads.add(thread);
        if (threads.size === 1) return thread;
        // A removed conversation takes no mails: nothing is folded into it, and it is not folded away again.
        for (const other of threads) {
            if (other !== thread && !await this._source.threadAlive(other)) threads.delete(other);
        }
        const sorted = [...threads].sort();
        const target = sorted[0] ?? thread;
        for (const other of sorted.slice(1)) await this._fold(other, target);
        return target;
    }


    /**
     * The first of the conversations (of a copy, then of the parent) that can still take the mail.
     * One that was removed (soft delete, for example by the cleanup) is passed over. With none left
     * the mail starts a conversation of its own, but keeps its parent.
     */
    private async _joinable(threads: Array<string | undefined>): Promise<string | undefined> {
        for (const thread of threads) {
            if (thread !== undefined && await this._source.threadAlive(thread)) return thread;
        }
        return undefined;
    }


    /** The mail this one answers: In-Reply-To first, then References from the newest. */
    private async _parentOf(mail: IParsedMail): Promise<IMailRecord | undefined> {
        const wanted = [...new Set([mail.inReplyTo, ...[...mail.references].reverse()].filter((id): id is string => id !== undefined && id !== mail.messageId))]
            .slice(0, MAX_ANCESTORS);
        if (wanted.length === 0) return undefined;
        const found = await this._source.mailsByMessageIds(wanted);
        for (const id of wanted) {
            const match = found.find((record) => record.messageId === id && record.thread);
            if (match) return match;
        }
        return undefined;
    }


    /**
     * Replies that arrived before this mail: they point at it — by In-Reply-To, or only in their
     * References — but have no parent yet. They get it as their parent, and their conversation,
     * started without it, is folded into this one. A reply already linked to this mail whose
     * conversation is still another one is the trace of a fold that stopped halfway: it is finished.
     */
    private async _adoptReplies(messageId: string, mail: string, thread: string): Promise<void> {
        const pointing = [...await this._source.repliesTo(messageId), ...await this._source.referencing(messageId)];
        const replies = [...new Map(pointing.map((reply) => [reply.hid, reply])).values()].filter((reply) => reply.hid !== mail);
        const orphans = replies.filter((reply) => !reply.parent);
        const folded = new Set<string>();
        for (const orphan of orphans) {
            await this._source.updateMail(orphan.hid, { mailParent: mail, mailThread: thread });
            if (orphan.thread && orphan.thread !== thread) folded.add(orphan.thread);
        }
        for (const reply of replies) {
            if (reply.parent === mail && reply.thread && reply.thread !== thread) folded.add(reply.thread);
        }
        if (orphans.length > 0) await this._widen(thread, orphans.map((orphan) => orphan.date));
        for (const other of folded) await this._fold(other, thread);
    }


    /** Moves every mail of one conversation into another and removes the empty one. */
    private async _fold(from: string, into: string): Promise<void> {
        const dates: Array<string | undefined> = [];
        // Read in rounds: a page holds a limited number of mails, and each round moves its page out.
        for (let round = 0; round < FOLD_ROUNDS; round++) {
            const mails = await this._source.mailsOfThread(from);
            if (mails.length === 0) break;
            for (const mail of mails) await this._source.updateMail(mail.hid, { mailThread: into });
            dates.push(...mails.map((mail) => mail.date));
        }
        await this._widen(into, dates);
        await this._keepPeople(from, into);
        await this._source.deleteThread(from);
    }


    /**
     * Carries over what people and workflows set on a conversation that goes away in a fold: the
     * kept conversation keeps its own category (else it takes the other one's), and its assignees
     * become those of both.
     */
    private async _keepPeople(from: string, into: string): Promise<void> {
        const [gone, kept] = await Promise.all([this._source.threadPeople(from), this._source.threadPeople(into)]);
        const assignees = [...new Set([...kept.assignees, ...gone.assignees])];
        const category = kept.category ?? gone.category;
        const changes: IFieldValues = {
            ...(category !== kept.category ? { threadCategory: category } : {}),
            ...(assignees.length !== kept.assignees.length ? { threadAssignees: assignees } : {}),
        };
        if (Object.keys(changes).length > 0) await this._source.updateThread(into, changes);
    }


    /** Widens a conversation's first and last date to its new mails. */
    private async _widen(thread: string, dates: Array<string | undefined>): Promise<void> {
        const current = await this._source.threadDates(thread);
        const { first, last } = span([current.first, current.last, ...dates]);
        if (first === current.first && last === current.last) return;
        await this._source.updateThread(thread, { ...(first ? { threadFirstDate: first } : {}), ...(last ? { threadLastDate: last } : {}) });
    }
}
