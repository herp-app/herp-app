import type { ISlotOverrides } from "herp-blocks";
import type { MailComposerOptions, SMTPTransportOptions } from "nodemailer";
import type { IMailTemplate } from "../template/types.js";
import type { HerpMailSource, IFieldValues, IMailbox, IMailRecord, ITemplateRef } from "./herpSource.js";
import type { IRecipient } from "./headers.js";
import { createTransport } from "nodemailer";
import { validateBlocks } from "herp-blocks";
import { renderMail } from "../template/render.js";
import { mailImageLoader } from "./imageLoader.js";
import { messageIdFor, normalizeSubject, parseRecipients, replyHeaders } from "./headers.js";
import { transportOptions } from "./smtp.js";

/**
 * @file One e-mail, start to finish: template + data → rendered mail → stored
 * as a Mail record → submitted over the mailbox's SMTP → marked sent or
 * failed. And the preview: the same html with the images inlined.
 *
 * The DATA is handed in, never fetched here: the workflow's fetch node loaded
 * the record with the job's permissions, so this app holds no domain
 * knowledge. The mail is stored BEFORE it goes out, under a Message-ID derived
 * from the node's idempotency key — a crash mid-send leaves a trace, and a
 * re-run sends nothing for a mail already marked sent (one left at `sending`
 * goes out again under the same Message-ID: at least once, never lost).
 */

/** Submits one message (mockable in specs). */
export interface IMailTransport {
    send(options: SMTPTransportOptions, message: MailComposerOptions): Promise<{ accepted: string[]; rejected: string[]; response: string }>;
}

/** nodemailer over SMTP: one connection per mail, closed after it. */
export const smtpTransport: IMailTransport = {
    async send(options, message) {
        const info = await createTransport(options).sendMail(message);
        return { accepted: info.accepted.map(String), rejected: info.rejected.map(String), response: info.response };
    },
};

/** What a preview or a send is about. */
interface IRenderInputs {
    template: ITemplateRef;
    data?: unknown;
    scopes?: Record<string, unknown>;
    currentUser?: unknown;
    /** The job's tenant, for the template's `tenant` scope. */
    tenant?: string;
    overrides?: ISlotOverrides;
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
    /** The engine's key of this node run — stable across re-runs, distinct per loop pass. */
    idempotencyKey: string;
    /** The job's user: a mail sent from a workflow names them as its author. */
    caller?: string;
}

export interface ISendResult extends Record<string, unknown> {
    mail: string;
    thread: string;
    messageId: string;
    accepted: string[];
    rejected: string[];
    warning?: string;
}

/** What the block registry finds wrong with a template, one sentence per issue. */
export function templateIssues(template: IMailTemplate): string[] {
    return validateBlocks(template.blocks, { target: "mail", styles: template.styles ?? {} })
        .map((issue) => `${issue.path} ${issue.message}`);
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

/** A failed submission in one line: the SMTP code and the server's words where nodemailer has them. */
function describeError(error: unknown): string {
    if (!error || typeof error !== "object") return String(error);
    const { code, responseCode, response, message } = error as { code?: unknown; responseCode?: unknown; response?: unknown; message?: unknown };
    const words = typeof response === "string" && response.length > 0 ? response : typeof message === "string" ? message : String(error);
    return [typeof code === "string" ? code : "", typeof responseCode === "number" ? String(responseCode) : "", words]
        .filter((part) => part.length > 0)
        .join(" ");
}

const addresses = (recipients: IRecipient[]) => recipients.map((recipient) => recipient.address);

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
        /** PEM of an internal certificate authority the mail server's certificate comes from. */
        private readonly _ca?: string,
    ) {}

    /** The preview: the mail's subject and html with the images inlined and the slots editable. */
    public async preview(request: IPreviewRequest): Promise<IMailPreview> {
        const template = await this._source.template(request.template, request.tenant);
        this._checkSources(template, request);
        const issues = templateIssues(template);
        const rendered = await renderMail(template, {
            data: request.data,
            scopes: request.scopes,
            currentUser: request.currentUser,
            tenant: request.tenant,
            overrides: request.overrides,
            preview: true,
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
        const parent = request.parent ? await this._source.mail(request.parent) : undefined;
        const scopes = parent ? { ...request.scopes, parent: parent.values } : request.scopes;
        const template = await this._source.template(request.template);
        this._checkSources(template, { data: request.data, scopes });
        const issues = templateIssues(template);
        if (issues.length > 0) console.warn(`[email] The template has issues: ${issues.join("; ")}`);

        const messageId = messageIdFor(request.idempotencyKey, mailbox.address);
        const running = this._inFlight.get(messageId);
        if (running) return running;
        const work = this._store(request, { mailbox, parent, scopes, template, messageId, to, cc, bcc });
        this._inFlight.set(messageId, work);
        try {
            return await work;
        } finally {
            this._inFlight.delete(messageId);
        }
    }


    private _checkSources(template: IMailTemplate, handed: { data?: unknown; scopes?: Record<string, unknown> }): void {
        const missing = missingSources(template, handed);
        // Loudly: a mail written without the data it is about looks finished and is wrong.
        if (missing.length > 0) throw new Error(`The template needs data it was not handed: ${missing.join(", ")}`);
    }


    private async _store(request: ISendRequest, prepared: {
        mailbox: IMailbox;
        parent?: IMailRecord;
        scopes?: Record<string, unknown>;
        template: IMailTemplate;
        messageId: string;
        to: IRecipient[];
        cc: IRecipient[];
        bcc: IRecipient[];
    }): Promise<ISendResult> {
        const { mailbox, parent, template, messageId, to, cc, bcc } = prepared;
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
            currentUser: request.currentUser,
            tenant: request.tenant,
            overrides: request.overrides,
            loadAsset: mailImageLoader((hid, preview) => this._source.asset(hid, preview)),
        });
        const files = [];
        for (const hid of request.attachments ?? []) files.push(await this._source.attachment(hid));

        const reply = parent ? replyHeaders(parent) : { references: [] };
        const now = new Date();
        const thread = existing?.thread ?? parent?.thread ?? await this._source.createThread({
            threadSubject: normalizeSubject(rendered.subject),
            threadFirstDate: now.toISOString(),
            threadLastDate: now.toISOString(),
        }, caller);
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
            mailText: rendered.text,
            mailHtml: rendered.html,
            mailAttachments: request.attachments ?? [],
            mailParent: parent?.hid,
            mailThread: thread,
            mailAssignment: "none",
            mailStatus: "sending",
        };
        // Stored before it is sent: a crash mid-send leaves a trace, and a re-run finds it by its id.
        let mail: string;
        if (existing) {
            await this._source.updateMail(existing.hid, record, caller);
            mail = existing.hid;
        } else {
            mail = await this._source.createMail(record, caller);
        }

        let info: Awaited<ReturnType<IMailTransport["send"]>>;
        try {
            info = await this._transport.send(transportOptions(mailbox, this._ca), {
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
        let warning: string | undefined;
        try {
            await this._source.updateMail(mail, { mailStatus: "sent", mailSendResult: result }, caller);
            await this._source.updateThread(thread, { threadLastDate: now.toISOString() }, caller);
        } catch (e) {
            // The mail is out; the workflow goes on, and the record says `sending` until someone looks.
            warning = `The mail went out, but its record could not be updated: ${e instanceof Error ? e.message : String(e)}`;
            console.warn(`[email] ${warning}`);
        }
        return { mail, thread, messageId, accepted: info.accepted, rejected: info.rejected, ...(warning ? { warning } : {}) };
    }
}
