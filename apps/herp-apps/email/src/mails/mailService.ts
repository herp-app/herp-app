import type { ISlotOverrides } from "herp-blocks";
import type { MailComposerOptions, SMTPTransportOptions } from "nodemailer";
import type { IMailFrame, IMailTemplate } from "../template/types.js";
import type { HerpMailSource, IFieldValues, IMailbox, IMailRecord, ISendAccount, ITemplateRef } from "./herpSource.js";
import type { IRecipient } from "./headers.js";
import type { IAppended } from "../imap/imapClient.js";
import { createTransport } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { validateBlocks } from "herp-blocks";
import { getHid, isHid, parseContentHid } from "herp-types";
import { BUNDLE } from "./herpSource.js";
import { mailTemplate } from "../template/documentType.js";
import { DEFAULT_LOCALE, renderMail } from "../template/render.js";
import { frameKeyOf } from "../template/types.js";
import { mailImageLoader } from "./imageLoader.js";
import { messageIdFor, normalizeSubject, parseRecipients, replyHeaders } from "./headers.js";
import { transportOptions } from "./smtp.js";
import { appendToSent } from "../imap/imapClient.js";
import { imapPlace } from "../imap/imapKey.js";
import { ownText } from "../receive/ownText.js";

/**
 * @file One e-mail, start to finish: template + data → rendered mail → stored
 * as a Mail record → submitted over the SMTP of the mailbox's send account →
 * marked sent or failed → put into the mailbox's Sent folder, as the same
 * bytes that went out. And the preview: the same html with the images inlined.
 *
 * The DATA is handed in, never fetched here: the workflow's fetch node loaded
 * the record with the job's permissions, so this app holds no domain
 * knowledge. The mail is stored BEFORE it goes out, under a Message-ID derived
 * from the node's idempotency key — a crash mid-send leaves a trace, and a
 * re-run sends nothing for a mail already marked sent (one left at `sending`
 * goes out again under the same Message-ID: at least once, never lost).
 * The record keeps the mail's own text, as for a received one — a reply's
 * quote of the mail it answers is that mail, already in the conversation;
 * what goes out, and the stored html, stay whole.
 *
 * A reply joins the conversation of the mail it answers, unless that mail or
 * its conversation was removed: then it starts a new one.
 *
 * A sent mail is linked to the record handed in as data (`mailLinks`) and is
 * then "assigned"; without such a record it links nothing and stays "none".
 * Only the data is linked, never a scope, and never a mail or conversation of
 * this app. The link is written once the mail went out, not when it is
 * stored: a send that fails links nothing, so its conversation is not shown
 * as assigned and the cleanup can remove it. A link the core refuses (an
 * installation may narrow the link field to some entities) is a warning; the
 * mail stays sent. A re-run that finds the stored mail with links leaves its
 * links and its assignment as they are — a person or a workflow may have
 * changed them since. A conversation started for a mail that could not be
 * stored is removed again.
 *
 * Besides the handed data, a template reads two records the app looks up
 * itself, for the frame's signature: the tenant (scope `tenant`) and the user
 * the job runs for (scope `currentUser`, unless the workflow hands one in).
 */

/** What the server said about a submitted message — and the message as it went out. */
export interface ITransportResult {
    accepted: string[];
    rejected: string[];
    response: string;
    /** The message's bytes; the copy in the Sent folder is these, not a second rendering. */
    raw?: Buffer;
}

/** Submits one message (mockable in specs). */
export interface IMailTransport {
    send(options: SMTPTransportOptions, message: MailComposerOptions): Promise<ITransportResult>;
}

/**
 * nodemailer over SMTP: one connection per mail, closed after it. The message is built once and
 * submitted as those bytes, so the Sent copy is exactly what the recipients got (Bcc stays out of
 * the headers, as on the wire, and in the envelope).
 */
export const smtpTransport: IMailTransport = {
    async send(options, message) {
        const node = new MailComposer({ ...message, disableFileAccess: true, disableUrlAccess: true }).compile();
        const raw = await node.build();
        const envelope = node.getEnvelope();
        const info = await createTransport(options).sendMail({ envelope: { from: envelope.from || "", to: envelope.to }, raw });
        return { accepted: info.accepted.map(String), rejected: info.rejected.map(String), response: info.response, raw };
    },
};

/** Puts a sent message into a mailbox's Sent folder (mockable in specs). */
export interface ISentFolder {
    append(mailbox: IMailbox, raw: Buffer, date: Date): Promise<IAppended>;
}

/** The Sent folder on the mailbox's IMAP server. */
export function imapSentFolder(ca?: string): ISentFolder {
    return { append: (mailbox, raw, date) => appendToSent(mailbox, raw, date, ca) };
}

/** What a preview or a send is about. */
interface IRenderInputs {
    template: ITemplateRef;
    data?: unknown;
    scopes?: Record<string, unknown>;
    currentUser?: unknown;
    /** The job's tenant; its record is the template's `tenant` scope. */
    tenant?: string;
    overrides?: ISlotOverrides;
    /** The user who asked: their record is `currentUser` when none is handed in. */
    caller?: string;
}

export interface IPreviewRequest extends IRenderInputs {}

export interface IMailPreview {
    subject: string;
    html: string;
    /** What the block registry finds wrong with the template, one sentence each. */
    issues?: string[];
}

export interface ISendRequest extends IRenderInputs {
    mailboxKey: string;
    to?: unknown;
    cc?: unknown;
    bcc?: unknown;
    /** The Mail this one answers: its headers thread the reply, its values are the scope `parent`. */
    parent?: string;
    /** Asset hids sent along as files. */
    attachments?: string[];
    /** The engine's key of this node run — stable across re-runs, distinct per loop pass. The job's
     *  user (`caller`) is also the mail's author. */
    idempotencyKey: string;
}

export interface ISendResult extends Record<string, unknown> {
    mail: string;
    thread: string;
    messageId: string;
    accepted: string[];
    rejected: string[];
    warning?: string;
}

/** Whether a user record is an app's own user (userType "app"), not a person. */
function isAppUser(user: Record<string, unknown>): boolean {
    const type = user.userType;
    return Array.isArray(type) ? type.includes("app") : type === "app";
}

/** What the block registry finds wrong with one list of blocks, each issue under the list's own name. */
function blockIssues(blocks: unknown, name: string, styles: IMailTemplate["styles"]): string[] {
    return validateBlocks(blocks, { documentType: mailTemplate, styles: styles ?? {} })
        .map((issue) => `${issue.path.replace(/^blocks/, name)} ${issue.message}`);
}

/** What the block registry finds wrong with a template, one sentence per issue. */
export function templateIssues(template: IMailTemplate): string[] {
    return [
        ...blockIssues(template.blocks, "blocks", template.styles),
        ...(template.after ? blockIssues(template.after, "after", template.styles) : []),
    ];
}

/** What the block registry finds wrong with a frame. */
export function frameIssues(frame: IMailFrame | undefined): string[] {
    if (!frame) return [];
    return [
        ...(frame.header ? blockIssues(frame.header, "frame.header", frame.styles) : []),
        ...(frame.footer ? blockIssues(frame.footer, "frame.footer", frame.styles) : []),
    ];
}

/** The sources a template declares as REQUIRED but was not handed. */
export function missingSources(template: IMailTemplate, handed: { data?: unknown; scopes?: Record<string, unknown> }): string[] {
    // Always available to a template, so never missing.
    const present = new Set<string>(["currentUser", "tenant", "item"]);
    if (handed.data !== undefined) present.add("record");
    for (const name of Object.keys(handed.scopes ?? {})) present.add(name);
    return Object.entries(template.data ?? {})
        .filter(([name, source]) => source.required === true && !present.has(name))
        .map(([name]) => name);
}

/**
 * A failed submission in one line: the SMTP code and the server's words where nodemailer has them.
 * A connection refused on every address of a host (`localhost` is ::1 and 127.0.0.1) arrives as an
 * AggregateError without a message of its own — its reasons are the ones of each address.
 */
function describeError(error: unknown): string {
    if (!error || typeof error !== "object") return String(error);
    const { code, responseCode, response, message, errors } = error as { code?: unknown; responseCode?: unknown; response?: unknown; message?: unknown; errors?: unknown };
    const causes = Array.isArray(errors)
        ? errors.map((cause) => (cause instanceof Error ? cause.message : String(cause))).filter((reason) => reason.length > 0).join(", ")
        : "";
    const words = typeof response === "string" && response.length > 0 ? response
        : typeof message === "string" && message.length > 0 ? message
        : causes.length > 0 ? causes : String(error);
    return [typeof code === "string" ? code : "", typeof responseCode === "number" ? String(responseCode) : "", words]
        .filter((part) => part.length > 0)
        .join(" ");
}

/**
 * What a sent mail links: the record the workflow handed in as data (a populated record, a hid, or
 * `{ _hid }`). Only a content record, as the link field without `references` takes nothing else, so
 * a data value that is no record (plain values for the template) links nothing. A mail or a
 * conversation of this app links nothing either: a reply that gets the mail it answers as data is
 * not "about" that mail, and linking it would mark the conversation assigned at once.
 */
export function dataLinkOf(data: unknown): { mailLinks?: string[]; mailAssignment: "assigned" | "none" } {
    const hid = getHid(data).trim();
    const type = isHid(hid) ? parseContentHid(hid) : undefined;
    if (!type || type.bundle === BUNDLE) return { mailAssignment: "none" };
    return { mailLinks: [hid], mailAssignment: "assigned" };
}

/** The links a stored mail has, as hids. */
function linksOf(value: unknown): string[] {
    return Array.isArray(value) ? value.map((entry) => getHid(entry)).filter((hid) => hid.length > 0) : [];
}

const addresses = (recipients: IRecipient[]) => recipients.map((recipient) => recipient.address);

/** The short date of a mail whose language sets no pattern: herp's own default (see the web's dateFormats). */
const DEFAULT_DATE_PATTERN = "dd.MM.yyyy";

/** A stored list of addresses. */
function listOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function sameList(first: string[], second: string[]): boolean {
    return first.length === second.length && [...first].sort().every((entry, index) => entry === [...second].sort()[index]);
}

export class MailService {

    /** Sends of this process still talking to their server, by Message-ID: a node re-run while
     *  one is in flight waits for it instead of sending a second time. */
    private readonly _inFlight = new Map<string, Promise<ISendResult>>();

    constructor(
        private readonly _source: HerpMailSource,
        private readonly _transport: IMailTransport = smtpTransport,
        /** PEM of an internal certificate authority the mail servers' certificates come from. */
        private readonly _ca?: string,
        private readonly _sent: ISentFolder = imapSentFolder(_ca),
    ) {}

    /** The preview: the mail's subject and html with the images inlined and the slots editable. */
    public async preview(request: IPreviewRequest): Promise<IMailPreview> {
        const template = await this._source.template(request.template, request.tenant);
        this._checkSources(template, request);
        const frame = await this._frame(template, request.tenant);
        const issues = [...templateIssues(template), ...frameIssues(frame)];
        const rendered = await renderMail(template, {
            data: request.data,
            scopes: request.scopes,
            ...await this._people(request),
            overrides: request.overrides,
            preview: true,
            frame,
            datePattern: await this._datePattern(template),
            loadAsset: mailImageLoader((hid, preview) => this._source.asset(hid, preview, request.tenant)),
        });
        return { subject: rendered.subject, html: rendered.html, ...(issues.length > 0 ? { issues } : {}) };
    }

    /** Renders, stores and sends one mail; a re-run of the same node run sends nothing again once the mail is marked sent. */
    public async send(request: ISendRequest): Promise<ISendResult> {
        const to = parseRecipients(request.to);
        const cc = parseRecipients(request.cc);
        const bcc = parseRecipients(request.bcc);
        if (to.length + cc.length + bcc.length === 0) throw new Error("The e-mail has no recipient");

        const mailbox = await this._source.mailbox(request.mailboxKey);
        const account = await this._source.sendAccount(mailbox);
        const parent = request.parent ? await this._source.mail(request.parent) : undefined;
        const scopes = parent ? { ...request.scopes, parent: parent.values } : request.scopes;
        const template = await this._source.template(request.template);
        this._checkSources(template, { data: request.data, scopes });
        const frame = await this._frame(template);
        const issues = [...templateIssues(template), ...frameIssues(frame)];
        if (issues.length > 0) console.warn(`[email] The template has issues: ${issues.join("; ")}`);

        const messageId = messageIdFor(request.idempotencyKey, mailbox.address);
        const running = this._inFlight.get(messageId);
        if (running) return running;
        const work = this._store(request, { mailbox, account, parent, scopes, template, frame, messageId, to, cc, bcc });
        this._inFlight.set(messageId, work);
        try {
            return await work;
        } finally {
            this._inFlight.delete(messageId);
        }
    }


    /**
     * The short date pattern of the template's language: what its translation sets as
     * `dateInputFormat`, so a mail reads its dates like herp's screens do; herp's default when the
     * translation sets none.
     */
    private async _datePattern(template: IMailTemplate): Promise<string> {
        const language = (template.locale ?? DEFAULT_LOCALE).split("-")[0];
        return (await this._source.datePattern(language)) ?? DEFAULT_DATE_PATTERN;
    }


    /** The frame a template is drawn in, from the tenant the template is read in. */
    private async _frame(template: IMailTemplate, tenant?: string): Promise<IMailFrame | undefined> {
        const key = frameKeyOf(template);
        return key ? this._source.frame(key, tenant) : undefined;
    }


    /**
     * The records of the `tenant` and `currentUser` scopes: a handed-in user wins over the caller's
     * record. An app's own user (a workflow started by an app's write) signs nothing: a signature
     * must not show "email.herp.app".
     */
    private async _people(request: IRenderInputs): Promise<{ tenant?: unknown; currentUser?: unknown }> {
        const [tenant, caller] = await Promise.all([
            this._source.tenantRecord(request.tenant),
            request.currentUser === undefined && request.caller ? this._source.user(request.caller) : undefined,
        ]);
        return { tenant, currentUser: request.currentUser ?? (caller && !isAppUser(caller) ? caller : undefined) };
    }


    private _checkSources(template: IMailTemplate, handed: { data?: unknown; scopes?: Record<string, unknown> }): void {
        const missing = missingSources(template, handed);
        // Loudly: a mail written without the data it is about looks finished and is wrong.
        if (missing.length > 0) throw new Error(`The template needs data it was not handed: ${missing.join(", ")}`);
    }


    private async _store(request: ISendRequest, prepared: {
        mailbox: IMailbox;
        account: ISendAccount;
        parent?: IMailRecord;
        scopes?: Record<string, unknown>;
        template: IMailTemplate;
        frame?: IMailFrame;
        messageId: string;
        to: IRecipient[];
        cc: IRecipient[];
        bcc: IRecipient[];
    }): Promise<ISendResult> {
        const { mailbox, account, parent, template, frame, messageId, to, cc, bcc } = prepared;
        const caller = request.caller;
        const existing = await this._source.outgoing(messageId, mailbox.hid);
        if (existing?.status === "sent") {
            // The key names the node run and loop pass, not the mail: a While loop re-run after a
            // reclaim can bring other recipients under a key already used. Skipping that one would
            // lose a mail without a word.
            const stored = [existing.values.mailTo, existing.values.mailCc, existing.values.mailBcc].map(listOf);
            const asked = [to, cc, bcc].map(addresses);
            if (stored.some((list, index) => !sameList(list, asked[index] ?? []))) {
                throw new Error(`This run already sent ${messageId} to ${stored.flat().join(", ")}; a mail to ${asked.flat().join(", ")} is no re-run of it`);
            }
            return { mail: existing.hid, thread: existing.thread ?? "", messageId, accepted: [], rejected: [] };
        }

        const rendered = await renderMail(template, {
            data: request.data,
            scopes: prepared.scopes,
            ...await this._people(request),
            overrides: request.overrides,
            frame,
            datePattern: await this._datePattern(template),
            loadAsset: mailImageLoader((hid, preview) => this._source.asset(hid, preview)),
        });
        const files = [];
        for (const hid of request.attachments ?? []) files.push(await this._source.attachment(hid));

        const reply = parent ? replyHeaders(parent) : { references: [] };
        const now = new Date();
        let started: string | undefined;
        const thread = existing?.thread ?? await this._parentThread(parent) ?? (started = await this._source.createThread({
            threadSubject: normalizeSubject(rendered.subject),
            threadFirstDate: now.toISOString(),
            threadLastDate: now.toISOString(),
        }, caller));
        const record: IFieldValues = {
            mailMessageId: messageId,
            mailInReplyTo: reply.inReplyTo,
            mailReferences: reply.references,
            mailFrom: mailbox.address,
            mailFromName: mailbox.senderName,
            mailTo: addresses(to),
            mailCc: addresses(cc),
            mailBcc: addresses(bcc),
            mailSubject: rendered.subject,
            mailDate: now.toISOString(),
            mailDirection: "out",
            mailMailbox: mailbox.hid,
            mailText: ownText(rendered.text),
            mailHtml: rendered.html,
            mailAttachments: request.attachments ?? [],
            mailParent: parent?.hid,
            mailThread: thread,
            mailStatus: "sending",
        };
        // Stored before it is sent: a crash mid-send leaves a trace, and a re-run finds it by its id.
        // It links nothing yet: the link to the data record is written once the mail went out.
        let mail: string;
        if (existing) {
            await this._source.updateMail(existing.hid, record, caller);
            mail = existing.hid;
        } else {
            try {
                mail = await this._source.createMail({ ...record, mailAssignment: "none" }, caller);
            } catch (e) {
                // Without its mail the new conversation stays empty, and a re-run would start another one.
                if (started) await this._source.deleteThread(started).catch(() => undefined);
                throw e;
            }
        }

        let info: ITransportResult;
        try {
            info = await this._transport.send(transportOptions(account, mailbox.address, this._ca), {
                from: { name: mailbox.senderName ?? "", address: mailbox.address },
                to, cc, bcc,
                subject: rendered.subject,
                text: rendered.text,
                html: rendered.html,
                messageId,
                date: now,
                ...(reply.inReplyTo ? { inReplyTo: reply.inReplyTo, references: reply.references } : {}),
                attachments: [...rendered.attachments, ...files],
            });
        } catch (e) {
            const reason = describeError(e);
            await this._source.updateMail(mail, { mailStatus: "failed", mailSendResult: reason }, caller).catch(() => undefined);
            throw new Error(`Sending failed: ${reason}`);
        }

        // A partly rejected mail went out to the others — it counts as sent, the result names who did not get it.
        const result = info.rejected.length > 0 ? `${info.response} (rejected: ${info.rejected.join(", ")})` : info.response;
        const warnings: string[] = [];
        try {
            await this._source.updateMail(mail, { mailStatus: "sent", mailSendResult: result }, caller);
            await this._source.updateThread(thread, { threadLastDate: now.toISOString() }, caller);
        } catch (e) {
            // The mail is out; the workflow goes on, and the record says `sending` until someone looks.
            warnings.push(`The mail went out, but its record could not be updated: ${e instanceof Error ? e.message : String(e)}`);
        }
        const linked = await this._linkData(mail, existing, request.data, caller);
        if (linked) warnings.push(linked);
        const copied = await this._copyToSent(mailbox, mail, info.raw, now, caller);
        if (copied) warnings.push(copied);
        for (const warning of warnings) console.warn(`[email] ${warning}`);
        return { mail, thread, messageId, accepted: info.accepted, rejected: info.rejected, ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}) };
    }


    /**
     * Links a sent mail to the data record and marks it assigned. A stored mail that has links
     * already keeps them and its assignment: a person or a workflow set them. Never fails the send —
     * the mail is out; a link the core refuses is a warning.
     */
    private async _linkData(mail: string, existing: IMailRecord | undefined, data: unknown, caller?: string): Promise<string | undefined> {
        const link = dataLinkOf(data);
        if (!link.mailLinks || linksOf(existing?.values.mailLinks).length > 0) return undefined;
        try {
            await this._source.updateMail(mail, link, caller);
            return undefined;
        } catch (e) {
            return `The mail went out, but it could not be linked to ${link.mailLinks.join(", ")}: ${e instanceof Error ? e.message : String(e)}`;
        }
    }


    /**
     * The conversation of the mail answered, when the reply can join it. A mail or conversation
     * that was removed (soft delete, for example by the cleanup) is still read by its hid, so this
     * checks both. Without one the reply starts a new conversation. Its In-Reply-To and References
     * stay, so mail clients still show it under the mail it answers.
     */
    private async _parentThread(parent: IMailRecord | undefined): Promise<string | undefined> {
        if (!parent?.thread || parent.deleted) return undefined;
        return await this._source.threadAlive(parent.thread) ? parent.thread : undefined;
    }


    /**
     * The sent mail into the mailbox's Sent folder, where the people working in a mail client look
     * for it. Never fails the send — the mail is out; a copy that did not land is a warning. Where
     * the server tells the copy's UID, the mail record learns its place, so the Sent-folder sync
     * finds it there instead of storing it twice (without that, the sync matches the Message-ID).
     */
    private async _copyToSent(mailbox: IMailbox, mail: string, raw: Buffer | undefined, date: Date, caller?: string): Promise<string | undefined> {
        if (!raw || !mailbox.saveToSent || !mailbox.imap) return undefined;
        try {
            const appended = await this._sent.append(await this._source.withImapPassword(mailbox), raw, date);
            await this._source.updateMail(mail, imapPlace(mailbox.hid, appended.folder, appended.uidValidity, appended.uid), caller);
            return undefined;
        } catch (e) {
            // Maybe the IMAP password was changed. The next login reads it again.
            this._source.forgetImapPassword(mailbox);
            return `The mail went out, but no copy reached the Sent folder: ${e instanceof Error ? e.message : String(e)}`;
        }
    }
}
