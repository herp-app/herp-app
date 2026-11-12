import type { IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { ISlotOverrides } from "herp-blocks";
import type { MailService } from "../mails/mailService.js";
import { contentTypeOf, getHid } from "herp-types";

/**
 * @file The workflow node "Send e-mail": renders a template with the record
 * the workflow fetched, stores the mail as a Mail record and submits it over
 * the SMTP of the mailbox's send account. Once it went out, the mail is
 * linked to the record handed in as data. Field contracts, input normalization
 * (recipients stay with the service, overrides, scopes, attachments here) and
 * the execute handler; rendering and sending are the MailService's job.
 */

const BUNDLE = "Bundle.6adbdc445f549b792fddbfa1";

export const NODE_NAME = "sendMail";

export interface ISendMailConfig {
    /** Machine name of the template — the job's tenant decides which record that is. */
    templateKey?: string;
    /** An exact template record; pins one tenant's, so only for a single-tenant workflow. */
    template?: string;
}

export interface ISendMailInputs {
    /** Machine name of the mailbox to send from, in the job's tenant. */
    mailboxKey?: string;
    /** Recipients: "Name <a@b>, c@d" or a list of such strings. */
    to?: unknown;
    cc?: unknown;
    bcc?: unknown;
    /** The Mail this one answers: its hid or the populated record. */
    parent?: unknown;
    /** Asset hids to attach (an addAsset node's `assetHid`). */
    attachments?: unknown;
    /** The record the mail is about — fetched by the workflow, not here. */
    data?: unknown;
    /** Further named sources for the template. */
    scopes?: unknown;
    /** Edited slot texts, keyed by slot key (the ask-user step's value). */
    overrides?: unknown;
    currentUser?: unknown;
}

export interface ISendMailOutputs extends Record<string, unknown> {
    mail: string;
    thread: string;
    messageId: string;
    accepted: string[];
    rejected: string[];
    warning?: string;
}

/** The slices of the app this node needs (mockable in specs). */
export interface ISendMailHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
}

// Same hid scheme as the core's node fields: the designer renders node
// contracts through <Form>, whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra,
} as IField);

/** Slot overrides as the ask-user step delivers them: an object, or the JSON string a text widget
 *  stored. Anything else is ignored rather than failing a mail over a stray value. */
export function readOverrides(raw: unknown): ISlotOverrides {
    const source = typeof raw === "string" && raw.trim().length > 0 ? safeParse(raw) : raw;
    if (!source || typeof source !== "object" || Array.isArray(source)) return {};
    const overrides: ISlotOverrides = {};
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
        if (typeof value === "string") overrides[key] = value;
    }
    return overrides;
}

function safeParse(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return undefined;
    }
}

/** Named sources as the workflow hands them in: an object of objects. Anything else is no source. */
export function readScopes(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    return raw as Record<string, unknown>;
}

/** The mail answered: its hid or the populated mail record. Anything else fails the node rather than
 *  sending the reply unthreaded. */
export function readParent(raw: unknown): string | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw === "string") return raw.trim() || undefined;
    const hid = getHid(raw);
    if (!hid) throw new Error(`Not a mail: ${JSON.stringify(raw)}`);
    return hid.trim() || undefined;
}

/** Attachments as asset hids: one hid, a list of them, or populated asset records. */
export function readAttachments(raw: unknown): string[] {
    const entries = Array.isArray(raw) ? raw : raw === undefined || raw === null || raw === "" ? [] : [raw];
    return entries.map((entry) => {
        const hid = getHid(entry).trim();
        if (!hid) throw new Error(`Not an attachment: ${JSON.stringify(entry)}`);
        return hid;
    });
}

/**
 * Workflow node "sendMail".
 *
 * SYNCHRONOUS, with a two-minute budget rather than the engine's 30 s default
 * (the same choice createPdf made): the async protocol cannot report a failed
 * execution, and a mail that did not go out must fail the node with the
 * server's reason. The SDK runs the handler in the job's tenant, so the
 * mailbox, the template and the stored mail are that tenant's.
 */
export function registerSendMailNode(host: ISendMailHost, mails: MailService): HerpAppNode<ISendMailInputs, ISendMailOutputs, ISendMailConfig> {
    const node = host.node<ISendMailInputs, ISendMailOutputs, ISendMailConfig>({
        name: NODE_NAME,
        label: "Send e-mail",
        description: "Renders an e-mail template with the given record, stores the mail and sends it from a mailbox",
        icon: "send",
        timeout: 120_000,
        configuration: {
            templateKey: field("templateKey", "string", "Template key", true, {
                description: "Machine name of the e-mail template (e.g. \"offerMail\"), taken from the job's tenant; "
                    + "a tenant without one falls back to the default tenant's",
            }),
            template: field("template", "reference", "Template (pinned)", true, {
                reference: { type: contentTypeOf("email", "emailTemplate") },
                description: "One exact template record instead of the key — only for a workflow that serves a single tenant",
            }),
        },
        inputs: {
            mailboxKey: field("mailboxKey", "string", "Mailbox key", false, {
                description: "Machine name of the mailbox to send from, in the job's tenant",
            }),
            to: field("to", "unknown", "To", true),
            cc: field("cc", "unknown", "Cc", true),
            bcc: field("bcc", "unknown", "Bcc", true),
            parent: field("parent", "unknown", "Answers mail", true, {
                description: "The mail this one answers: the reply joins its conversation, and the template reads it as scope `parent`",
            }),
            attachments: field("attachments", "unknown", "Attachments", true, { description: "Asset hids to attach" }),
            data: field("data", "unknown", "Record", true, {
                description: "The record the mail is about: the template reads it, and the sent mail is linked to it and marked assigned",
            }),
            scopes: field("scopes", "unknown", "Further sources", true),
            overrides: field("overrides", "unknown", "Edited texts", true),
            currentUser: field("currentUser", "unknown", "Current user", true),
        },
        outputs: {
            mail: field("mail", "string", "Mail"),
            thread: field("thread", "string", "Conversation"),
            messageId: field("messageId", "string", "Message-ID"),
            accepted: field("accepted", "unknown", "Accepted recipients"),
            rejected: field("rejected", "unknown", "Rejected recipients"),
            warning: field("warning", "string", "Warning", true),
        },
    });

    node.onExecute(async (request) => {
        const key = typeof request.config?.templateKey === "string" ? request.config.templateKey.trim() : "";
        const hid = typeof request.config?.template === "string" ? request.config.template.trim() : "";
        if (!key && !hid) throw new Error(`Node "${NODE_NAME}": a template key (or a pinned template) is required`);
        const mailboxKey = typeof request.inputs.mailboxKey === "string" ? request.inputs.mailboxKey.trim() : "";
        if (!mailboxKey) throw new Error(`Node "${NODE_NAME}": a mailbox key is required`);

        const result = await mails.send({
            // The key wins: a workflow that names both means the key.
            template: key ? { key } : { hid },
            mailboxKey,
            to: request.inputs.to,
            cc: request.inputs.cc,
            bcc: request.inputs.bcc,
            parent: readParent(request.inputs.parent),
            attachments: readAttachments(request.inputs.attachments),
            data: request.inputs.data,
            scopes: readScopes(request.inputs.scopes),
            overrides: readOverrides(request.inputs.overrides),
            currentUser: request.inputs.currentUser,
            tenant: request.tenant,
            idempotencyKey: request.idempotencyKey,
            caller: request.caller,
        });
        return { outputs: result };
    });

    return node;
}
