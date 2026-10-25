import type { IAsset, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailTemplate } from "../template/types.js";
import type { IMailAsset } from "../template/images.js";
import { currentTenant } from "herp-connect";

/**
 * @file The herp side of the mail service: this app's own records (templates,
 * mailboxes, mails, threads) and the asset bytes a mail inlines or attaches.
 * Deliberately the only thing it reads: the record a mail is about arrives as
 * a node input from the workflow's fetch node, so the app needs no permission
 * on anyone's business data.
 *
 * Inside a workflow node every call goes to the job's tenant without being
 * told (the SDK runs the node in it). The preview route names its tenant
 * itself. A template is selected by KEY and falls back to the default
 * tenant's, so one shared template stays possible — its images, uploaded in
 * the default tenant, are read there next; a mailbox never falls back — it
 * belongs to one tenant, and a fallback would send as another tenant's sender.
 */

/** Read options of a tenant-scoped read; `null` reads the installation's default tenant on purpose. */
interface IReadOptions {
    tenant?: string | null;
}

/** The slices of herp-connect's content client this source needs (mockable in specs). */
export interface IMailContentClient {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString, options?: IReadOptions): Promise<T>;
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: IReadOptions): Promise<IListResponse<T>>;
    createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: IReadOptions): Promise<T>;
    updateRaw<T extends IValues>(id: string, content: Partial<T>, options?: IReadOptions): Promise<T>;
}

/** The slices of herp-connect's REST client this source needs. */
export interface IMailRestClient {
    get<T>(path: string, params?: RestApiQueryString, options?: IReadOptions): Promise<{ data: T }>;
    getBinary(path: string, options?: IReadOptions): Promise<{ data: Buffer; contentType?: string }>;
}

/** Which template to render: by key (per tenant, the normal way) or pinned by hid. */
export interface ITemplateRef {
    key?: string;
    hid?: string;
}

export type SmtpSecurity = "starttls" | "tls" | "none";

/** A mailbox as the sender reads it. */
export interface IMailbox {
    hid: string;
    key: string;
    address: string;
    senderName?: string;
    smtp: {
        host: string;
        port?: number;
        security: SmtpSecurity;
        user?: string;
        password?: string;
    };
}

/** What sending reads of an existing mail: the threading headers, its thread and its state. */
export interface IMailRecord {
    hid: string;
    messageId?: string;
    inReplyTo?: string;
    references: string[];
    subject?: string;
    thread?: string;
    status?: "sending" | "sent" | "failed";
    /** The record's raw values — a reply's template reads them as scope `parent`. */
    values: IValues;
}

/** The fields a write sets — no `_hid`, the core assigns it. */
export type IFieldValues = Record<string, unknown>;

/** A file attached to a mail. */
export interface IMailFile {
    filename: string;
    contentType: string;
    content: Buffer;
}

export const BUNDLE = "email";
export const MAIL_PREFIX = "Content__email__mail.";
const ASSET_PREFIX = "Content__system__assets.";

/** Fields of `emailTemplate` (see config/fields/emailTemplate/). */
const TEMPLATE_DOCUMENT = "templateDocument";
const TEMPLATE_KEY = "templateKey";
const TEMPLATE_ACTIVE = "templateActive";

/** Fields of `mailbox`. */
const MAILBOX_KEY = "mailboxKey";
const MAILBOX_ACTIVE = "mailboxActive";

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function texts(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0) : [];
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

function securityOf(value: unknown): SmtpSecurity {
    return value === "tls" || value === "none" ? value : "starttls";
}

function assetId(hid: string): string {
    return hid.startsWith(ASSET_PREFIX) ? hid.slice(ASSET_PREFIX.length) : hid;
}

/** A stored template document: parsed when it travelled as text (the textarea, hand-edited yml). */
function readTemplate(value: unknown): IMailTemplate | undefined {
    let parsed: unknown = value;
    if (typeof value === "string") {
        try {
            parsed = JSON.parse(value);
        } catch {
            return undefined;
        }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as IMailTemplate;
}

export function readMailRecord(values: IValues): IMailRecord {
    const status = values.mailStatus;
    return {
        hid: String(values._hid),
        messageId: text(values.mailMessageId),
        inReplyTo: text(values.mailInReplyTo),
        references: texts(values.mailReferences),
        subject: text(values.mailSubject),
        thread: hidOf(values.mailThread),
        status: status === "sending" || status === "sent" || status === "failed" ? status : undefined,
        values,
    };
}

export class HerpMailSource {

    constructor(private readonly _content: IMailContentClient, private readonly _rest: IMailRestClient) {}

    /** The template of a ref — by key in the tenant (else the default tenant's), or pinned by hid. */
    public async template(ref: ITemplateRef, tenant?: string): Promise<IMailTemplate> {
        const record = ref.hid
            ? await this._content.getRaw(ref.hid, undefined, { tenant })
            : await this._templateByKey(ref.key ?? "", tenant);
        const name = ref.hid ?? `${TEMPLATE_KEY} "${ref.key}"`;
        if (!record) throw new Error(`No active e-mail template ${name} in this tenant`);
        const template = readTemplate(record[TEMPLATE_DOCUMENT]);
        if (!template) throw new Error(`E-mail template ${name} carries no readable template document`);
        // Told apart on purpose: broken JSON is a different mistake from a document that parses
        // but has nothing to send.
        if (!Array.isArray(template.blocks)) throw new Error(`E-mail template ${name} has no blocks`);
        return template;
    }

    /** The active mailbox of `key` in the job's tenant. Two of one key would make the sender a guess. */
    public async mailbox(key: string): Promise<IMailbox> {
        const found = await this._content.listRaw(BUNDLE, "mailbox", {
            filter: JSON.stringify({ fields: { [MAILBOX_KEY]: { $eq: key }, [MAILBOX_ACTIVE]: { $ne: false } } }),
            limit: 2,
        });
        if (found.data.length > 1) throw new Error(`Mailbox key "${key}" is ambiguous in this tenant`);
        const record = found.data[0];
        const address = text(record?.mailboxAddress);
        const host = text(record?.mailboxSmtpHost);
        if (!record || !address || !host) throw new Error(`No active mailbox "${key}" in this tenant`);
        const port = record.mailboxSmtpPort;
        return {
            hid: String(record._hid),
            key,
            address: address.toLowerCase(),
            senderName: text(record.mailboxSenderName),
            smtp: {
                host,
                port: typeof port === "number" && Number.isFinite(port) ? port : undefined,
                security: securityOf(record.mailboxSmtpSecurity),
                user: text(record.mailboxUser),
                password: typeof record.mailboxPassword === "string" && record.mailboxPassword.length > 0 ? record.mailboxPassword : undefined,
            },
        };
    }

    /** A mail this one answers; it has to be one of this app's mails. */
    public async mail(hid: string): Promise<IMailRecord> {
        if (!hid.startsWith(MAIL_PREFIX)) throw new Error(`${hid} is no e-mail`);
        const values = await this._content.getRaw<IValues>(hid);
        if (!values?._hid) throw new Error(`The e-mail ${hid} could not be read`);
        return readMailRecord(values);
    }

    /** The outgoing mail a mailbox already holds under a Message-ID — a re-run after a reclaim. */
    public async outgoing(messageId: string, mailbox: string): Promise<IMailRecord | undefined> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", {
            filter: JSON.stringify({ fields: { mailMessageId: { $eq: messageId }, mailDirection: { $eq: "out" }, mailMailbox: { $eq: mailbox } } }),
            limit: 1,
        });
        return found.data[0] ? readMailRecord(found.data[0]) : undefined;
    }

    /**
     * An image's bytes for the renderer; undefined when it cannot be read — the mail leaves it out.
     * A shared template of the default tenant names the default tenant's images, which the job's
     * tenant cannot read: those are read there next.
     */
    public async asset(hid: string, preview: boolean, tenant?: string): Promise<IMailAsset | undefined> {
        const path = `/assets/${assetId(hid)}/${preview ? "preview" : "blob"}`;
        const attempts: IReadOptions[] = tenant || currentTenant() ? [{ tenant }, { tenant: null }] : [{ tenant }];
        for (const options of attempts) {
            try {
                const result = await this._rest.getBinary(path, options);
                return { data: result.data, contentType: result.contentType ?? "application/octet-stream" };
            } catch {
                // Next attempt; an image read nowhere is left out of the mail.
            }
        }
        return undefined;
    }

    /** A file to attach, with the name and type it was uploaded under. Unreadable is an error: an
     *  offer mail without its offer is wrong, not incomplete. */
    public async attachment(hid: string): Promise<IMailFile> {
        const id = assetId(hid);
        try {
            const { data: asset } = await this._rest.get<IAsset>(`/assets/${id}`);
            const { data, contentType } = await this._rest.getBinary(`/assets/${id}/blob`);
            return {
                filename: text(asset?.filename) ?? "attachment",
                contentType: text(asset?.blob?.mimeType) ?? contentType ?? "application/octet-stream",
                content: data,
            };
        } catch (e) {
            throw new Error(`The attachment ${hid} could not be read: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    public async createThread(values: IFieldValues, caller?: string): Promise<string> {
        const created = await this._content.createRaw<IValues>(BUNDLE, "mailThread", { ...values, ...authored(caller, true) });
        return String(created._hid);
    }

    public async updateThread(hid: string, values: IFieldValues, caller?: string): Promise<void> {
        await this._content.updateRaw<IValues>(hid, { ...values, ...authored(caller, false) });
    }

    public async createMail(values: IFieldValues, caller?: string): Promise<string> {
        const created = await this._content.createRaw<IValues>(BUNDLE, "mail", { ...values, ...authored(caller, true) });
        return String(created._hid);
    }

    public async updateMail(hid: string, values: IFieldValues, caller?: string): Promise<void> {
        await this._content.updateRaw<IValues>(hid, { ...values, ...authored(caller, false) });
    }


    /**
     * The active template of `key` in this tenant, else the default tenant's. The fallback is what
     * makes a shared template possible: one "offer" in the default tenant, and only a tenant that
     * wants a different one creates its own.
     */
    private async _templateByKey(key: string, tenant?: string): Promise<IValues | undefined> {
        if (key.length === 0) return undefined;
        const params: RestApiQueryString = {
            filter: JSON.stringify({ fields: { [TEMPLATE_KEY]: { $eq: key }, [TEMPLATE_ACTIVE]: { $ne: false } } }),
            limit: 1,
        };
        const own = await this._content.listRaw<IValues>(BUNDLE, "emailTemplate", params, { tenant });
        if (own.data[0]) return own.data[0];
        if (!tenant && !currentTenant()) return undefined;
        const shared = await this._content.listRaw<IValues>(BUNDLE, "emailTemplate", params, { tenant: null });
        return shared.data[0];
    }
}

/**
 * The audit fields naming the job's user: a mail someone sent from a workflow is created in their
 * name, not the app's. On a later write the core treats an `updatedBy` equal to the stored one as an
 * echo and stamps the acting app instead — so after the `sent` status write a mail and its thread
 * name the app as their last editor (a core limit; it still wins when someone else edited between).
 */
function authored(caller: string | undefined, created: boolean): IFieldValues {
    if (!caller) return {};
    return created ? { createdBy: caller, updatedBy: caller } : { updatedBy: caller };
}
