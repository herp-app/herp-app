import type { IAsset, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailTemplate } from "../template/types.js";
import type { IMailAsset } from "../template/images.js";
import { currentTenant } from "herp-connect";
import { builtInTemplate } from "../template/builtIn.js";

/**
 * @file The herp side of the mail service: this app's own records (send
 * accounts, templates, mailboxes, mails, threads) and the asset bytes a mail
 * inlines or attaches. Deliberately the only thing it reads: the record a
 * mail is about arrives as a node input from the workflow's fetch node, so
 * the app needs no permission on anyone's business data.
 *
 * Inside a workflow node every call goes to the job's tenant without being
 * told (the SDK runs the node in it); the watcher runs each mailbox in the
 * mailbox's tenant the same way. The preview route names its tenant itself.
 * A template is selected by KEY and falls back to the default tenant's, so
 * one shared template stays possible — its images, uploaded in the default
 * tenant, are read there next — and last to the one the app brings along
 * (template/builtIn.ts); a mailbox never falls back — it belongs to one
 * tenant, and a fallback would send as another tenant's sender.
 *
 * The passwords of mailboxes and send accounts are secret fields. They are never in the records,
 * the app reads them from the core's secret store when it logs in.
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
    deleteRaw<T extends IValues>(id: string, options?: IReadOptions): Promise<T>;
    /** The value of a secret field of one of this app's records; undefined when none is stored. */
    revealSecret(hid: string, path: Array<string>): Promise<string | undefined>;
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

export type MailSecurity = "starttls" | "tls" | "none";

/** A login to a mail server — SMTP for a send account, IMAP for a mailbox. */
export interface IServerLogin {
    host: string;
    port?: number;
    security: MailSecurity;
    user?: string;
    /**
     * Not in the record: a secret field. sendAccount() reads it from the secret store, an IMAP
     * login gets it from withImapPassword().
     */
    password?: string;
}

/** The SMTP account mailboxes send with. */
export interface ISendAccount {
    hid: string;
    name: string;
    smtp: IServerLogin;
}

/** Where reading a mailbox's server stopped — the `mailboxSync` document. */
export interface IMailboxSync {
    inboxUidValidity?: string;
    inboxLastUid?: number;
    sentFolder?: string;
    sentUidValidity?: string;
    sentLastUid?: number;
    lastSyncAt?: string;
    lastError?: string;
}

/** The sync state as it is written: every entry named, a cleared one as `null` (left out, it would keep its value). */
export type IMailboxSyncWrite = { [K in keyof IMailboxSync]-?: IMailboxSync[K] | null };

/** A mailbox: the address mails go out from and come in at. */
export interface IMailbox {
    hid: string;
    key: string;
    address: string;
    senderName?: string;
    active: boolean;
    /** The send account's hid; a mailbox without one only receives. */
    sendAccount?: string;
    /** Put the mails herp sends into the Sent folder. */
    saveToSent: boolean;
    /** The IMAP login; a mailbox without an IMAP host only sends. */
    imap?: IServerLogin;
    receive: boolean;
    sync: IMailboxSync;
    /** The tenant the record belongs to. */
    tenant?: string;
}

/** What sending and receiving read of an existing mail: its headers, its place and its state. */
export interface IMailRecord {
    hid: string;
    messageId?: string;
    inReplyTo?: string;
    references: string[];
    subject?: string;
    thread?: string;
    parent?: string;
    mailbox?: string;
    direction?: "in" | "out";
    /** The sender's address and the recipients, lower-cased as stored. */
    from?: string;
    to: string[];
    cc: string[];
    /** Where the sender wants answers to go (Reply-To); empty when the mail named none, answers then go to From. */
    replyTo: string[];
    date?: string;
    imapKey?: string;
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

/** The tenants entity; it belongs to no tenant, and its oldest record is the installation's default tenant. */
const TENANTS = { bundle: "system", entity: "tenants" };

/** Fields of `mailbox`. */
const MAILBOX_KEY = "mailboxKey";
const MAILBOX_ACTIVE = "mailboxActive";
const MAILBOX_RECEIVE = "mailboxReceive";

/** The secret fields of `mailbox` and `sendAccount`. A read shows only their status. */
const MAILBOX_PASSWORD = "mailboxPassword";
const SEND_ACCOUNT_PASSWORD = "sendAccountPassword";

/** Records a query hands back at most — mailboxes of a tenant, mails of a thread, tenants. */
const LIST_LIMIT = 1000;

/** Records per page of a listing read to its end; the core caps a page at 500. */
const PAGE = 500;

/** Message-IDs per lookup: a GET carries its filter in the query string, which servers cap. */
const IDS_PER_QUERY = 25;

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function texts(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0) : [];
}

/** A stored list of addresses, lower-cased. */
function addressesOf(value: unknown): string[] {
    return texts(value).map((address) => address.trim().toLowerCase()).filter((address) => address.length > 0);
}

function numberOf(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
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

function securityOf(value: unknown, fallback: MailSecurity): MailSecurity {
    return value === "tls" || value === "starttls" || value === "none" ? value : fallback;
}

/** A password as the secret store gives it: kept as it is, spaces included. */
function passwordOf(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The mailbox a record describes. Its IMAP login has no password: see withImapPassword(). */
export function readMailbox(record: IValues): IMailbox {
    const imapHost = text(record.mailboxImapHost);
    const sync = record.mailboxSync && typeof record.mailboxSync === "object" ? record.mailboxSync as Record<string, unknown> : {};
    return {
        hid: String(record._hid),
        key: text(record[MAILBOX_KEY]) ?? "",
        address: (text(record.mailboxAddress) ?? "").toLowerCase(),
        senderName: text(record.mailboxSenderName),
        active: record[MAILBOX_ACTIVE] !== false,
        sendAccount: hidOf(record.mailboxSendAccount),
        saveToSent: record.mailboxSaveToSent !== false,
        ...(imapHost ? {
            imap: {
                host: imapHost,
                port: numberOf(record.mailboxImapPort),
                security: securityOf(record.mailboxImapSecurity, "tls"),
                user: text(record.mailboxUser),
            },
        } : {}),
        receive: record[MAILBOX_RECEIVE] === true,
        sync: {
            inboxUidValidity: text(sync.inboxUidValidity),
            inboxLastUid: numberOf(sync.inboxLastUid),
            sentFolder: text(sync.sentFolder),
            sentUidValidity: text(sync.sentUidValidity),
            sentLastUid: numberOf(sync.sentLastUid),
            lastSyncAt: text(sync.lastSyncAt),
            lastError: text(sync.lastError),
        },
        tenant: hidOf(record.tenant),
    };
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
    const direction = values.mailDirection;
    return {
        hid: String(values._hid),
        messageId: text(values.mailMessageId),
        inReplyTo: text(values.mailInReplyTo),
        references: texts(values.mailReferences),
        subject: text(values.mailSubject),
        thread: hidOf(values.mailThread),
        parent: hidOf(values.mailParent),
        mailbox: hidOf(values.mailMailbox),
        direction: direction === "in" || direction === "out" ? direction : undefined,
        from: text(values.mailFrom)?.toLowerCase(),
        to: addressesOf(values.mailTo),
        cc: addressesOf(values.mailCc),
        replyTo: addressesOf(values.mailReplyTo),
        date: text(values.mailDate),
        imapKey: text(values.mailImapKey),
        status: status === "sending" || status === "sent" || status === "failed" ? status : undefined,
        values,
    };
}

/** The HTTP status of a failed herp-connect call (an axios error), if it has one. */
export function statusOf(error: unknown): number | undefined {
    const status = (error as { response?: { status?: unknown } } | undefined)?.response?.status;
    return typeof status === "number" ? status : undefined;
}

/** A list filter on field values, as the core's list endpoint reads it. */
function where(fields: Record<string, Record<string, unknown>>, limit: number): RestApiQueryString {
    return { filter: JSON.stringify({ fields }), limit };
}

export class HerpMailSource {

    /** IMAP passwords read from the secret store, by mailbox hid. Kept until a login with one fails. */
    private readonly _imapPasswords = new Map<string, Promise<string | undefined>>();

    constructor(private readonly _content: IMailContentClient, private readonly _rest: IMailRestClient) {}

    /**
     * The mailbox with its IMAP password from herp's secret store. The watcher logs in again and
     * again, so a password is read only once and then kept. After a failed login call
     * forgetImapPassword(), then the next login reads it again. So a changed password is picked up.
     */
    public async withImapPassword(mailbox: IMailbox): Promise<IMailbox> {
        if (!mailbox.imap) return mailbox;
        let password = this._imapPasswords.get(mailbox.hid);
        if (!password) {
            const read = this._content.revealSecret(mailbox.hid, [MAILBOX_PASSWORD]).then(passwordOf);
            password = read;
            this._imapPasswords.set(mailbox.hid, read);
            // A failed read is not kept.
            read.catch(() => {
                if (this._imapPasswords.get(mailbox.hid) === read) this._imapPasswords.delete(mailbox.hid);
            });
        }
        return { ...mailbox, imap: { ...mailbox.imap, password: await password } };
    }

    /** Drops the kept IMAP password of a mailbox, after a failed login. */
    public forgetImapPassword(mailbox: IMailbox): void {
        this._imapPasswords.delete(mailbox.hid);
    }

    /**
     * The template of a ref — by key in the tenant (else the default tenant's, else the app's
     * built-in one of that key), or pinned by hid, which never falls back.
     */
    public async template(ref: ITemplateRef, tenant?: string): Promise<IMailTemplate> {
        const record = ref.hid
            ? await this._content.getRaw(ref.hid, undefined, { tenant })
            : await this._templateByKey(ref.key ?? "", tenant);
        const name = ref.hid ?? `${TEMPLATE_KEY} "${ref.key}"`;
        if (!record) {
            const builtIn = ref.hid ? undefined : builtInTemplate(ref.key);
            if (builtIn) return builtIn;
            throw new Error(`No active e-mail template ${name} in this tenant`);
        }
        const template = readTemplate(record[TEMPLATE_DOCUMENT]);
        if (!template) throw new Error(`E-mail template ${name} carries no readable template document`);
        // Told apart on purpose: broken JSON is a different mistake from a document that parses
        // but has nothing to send.
        if (!Array.isArray(template.blocks)) throw new Error(`E-mail template ${name} has no blocks`);
        return template;
    }

    /** The active mailbox of `key` in the job's tenant. Two of one key would make the sender a guess. */
    public async mailbox(key: string): Promise<IMailbox> {
        const found = await this._content.listRaw(BUNDLE, "mailbox", where({ [MAILBOX_KEY]: { $eq: key }, [MAILBOX_ACTIVE]: { $ne: false } }, 2));
        if (found.data.length > 1) throw new Error(`Mailbox key "${key}" is ambiguous in this tenant`);
        const record = found.data[0];
        const mailbox = record ? readMailbox(record) : undefined;
        if (!mailbox || mailbox.address.length === 0) throw new Error(`No active mailbox "${key}" in this tenant`);
        return mailbox;
    }

    /** A mailbox by hid in a tenant; undefined once it is gone. Any other failure is thrown — herp being
     *  away for a moment is no reason to stop watching a mailbox. */
    public async mailboxByHid(hid: string, tenant?: string | null): Promise<IMailbox | undefined> {
        try {
            const record = await this._content.getRaw<IValues>(hid, undefined, { tenant });
            return record?._hid ? readMailbox(record) : undefined;
        } catch (e) {
            if (statusOf(e) === 404) return undefined;
            throw e;
        }
    }

    /**
     * The mailbox a mail is answered from, by hid: the checks `mailbox()` makes (active, an address),
     * a send account it can send with, and the job's tenant. A mailbox of another tenant is not read
     * there at all; one without a tenant is the default tenant's and readable from every tenant, so
     * it is compared — a reply must never go out as another tenant's sender. Each refusal names the
     * mailbox, never anything of its login.
     */
    public async sendingMailboxByHid(hid: string, tenant?: string): Promise<IMailbox> {
        const mailbox = await this.mailboxByHid(hid, tenant);
        if (!mailbox) throw new Error(`The mailbox ${hid} does not exist in this tenant`);
        const name = mailbox.key || hid;
        if (!await this._ofTenant(mailbox, tenant)) throw new Error(`Mailbox "${name}" belongs to another tenant`);
        if (!mailbox.active) throw new Error(`Mailbox "${name}" is inactive`);
        if (mailbox.address.length === 0) throw new Error(`Mailbox "${name}" has no address`);
        if (mailbox.key.length === 0) throw new Error(`Mailbox ${hid} has no key to send from`);
        // Read to be sure it can send; what it holds stays here. Its password is not read for this.
        await this._sendAccountRecord(mailbox);
        return mailbox;
    }

    /** The addresses of a tenant's active mailboxes, lower-cased — our own side of a conversation. */
    public async ownAddresses(tenant?: string | null): Promise<string[]> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mailbox", where({ [MAILBOX_ACTIVE]: { $ne: false } }, LIST_LIMIT), { tenant });
        return [...new Set(found.data.map(readMailbox).map((mailbox) => mailbox.address).filter((address) => address.length > 0))];
    }

    /** The mailboxes of a tenant that receive: active, "Receive" on, an IMAP host named. */
    public async receivingMailboxes(tenant: string | null): Promise<IMailbox[]> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mailbox", where({ [MAILBOX_RECEIVE]: { $eq: true }, [MAILBOX_ACTIVE]: { $ne: false } }, LIST_LIMIT), { tenant });
        return found.data.map(readMailbox).filter((mailbox) => mailbox.imap !== undefined && mailbox.address.length > 0);
    }

    /** Every tenant of the installation, by hid — mailboxes are read tenant by tenant. */
    public async tenants(): Promise<string[]> {
        const found = await this._content.listRaw<IValues>(TENANTS.bundle, TENANTS.entity, { limit: LIST_LIMIT }, { tenant: null });
        return found.data.map((record) => String(record._hid));
    }

    /** The installation's default tenant, as the core picks it: the oldest one. */
    public async defaultTenant(): Promise<string | undefined> {
        const found = await this._content.listRaw<IValues>(TENANTS.bundle, TENANTS.entity, { sort: JSON.stringify({ createdAt: 1 }), limit: 1 }, { tenant: null });
        return found.data[0] ? String(found.data[0]._hid) : undefined;
    }

    /** Where reading a mailbox stopped, written after a sync — the document as a whole. */
    public async saveSync(mailbox: IMailbox, sync: IMailboxSyncWrite): Promise<void> {
        await this._content.updateRaw<IValues>(mailbox.hid, { mailboxSync: sync }, { tenant: mailbox.tenant });
    }

    /**
     * The send account a mailbox names; a mailbox without one cannot send. Send accounts belong to no
     * tenant (one serves every mailbox), so the read works from any tenant's work. Its password is
     * read from the secret store for each send. Sending is rare, so it is not kept.
     */
    public async sendAccount(mailbox: IMailbox): Promise<ISendAccount> {
        const { hid, name, host, port, security, user } = await this._sendAccountRecord(mailbox);
        let password: string | undefined;
        try {
            password = passwordOf(await this._content.revealSecret(hid, [SEND_ACCOUNT_PASSWORD]));
        } catch (e) {
            throw new Error(`The password of the send account of mailbox "${mailbox.key}" could not be read: ${e instanceof Error ? e.message : String(e)}`);
        }
        return { hid, name, smtp: { host, port, security, user, password } };
    }

    /** The send account record a mailbox names, checked so it can send, without its password. */
    private async _sendAccountRecord(mailbox: IMailbox): Promise<{ hid: string; name: string } & Omit<IServerLogin, "password">> {
        if (!mailbox.sendAccount) throw new Error(`Mailbox "${mailbox.key}" has no send account; pick one on the mailbox`);
        let record: IValues | undefined;
        try {
            record = await this._content.getRaw<IValues>(mailbox.sendAccount);
        } catch (e) {
            throw new Error(`The send account of mailbox "${mailbox.key}" could not be read: ${e instanceof Error ? e.message : String(e)}`);
        }
        // A deleted record is still read by its hid: removing an account has to stop its use.
        if (!record?._hid || record.deleted === true) throw new Error(`The send account of mailbox "${mailbox.key}" was deleted; pick another one on the mailbox`);
        const host = text(record.sendAccountHost);
        if (!host) throw new Error(`The send account of mailbox "${mailbox.key}" names no SMTP host`);
        return {
            hid: String(record._hid),
            name: text(record.sendAccountName) ?? mailbox.sendAccount,
            host,
            port: numberOf(record.sendAccountPort),
            security: securityOf(record.sendAccountSecurity, "starttls"),
            user: text(record.sendAccountUser),
        };
    }

    /** A mail this one answers; it has to be one of this app's mails, in the tenant. */
    public async mail(hid: string, tenant?: string | null): Promise<IMailRecord> {
        if (!hid.startsWith(MAIL_PREFIX)) throw new Error(`${hid} is no e-mail`);
        let values: IValues | undefined;
        try {
            values = await this._content.getRaw<IValues>(hid, undefined, { tenant });
        } catch (e) {
            // Gone, or another tenant's — which the core does not tell apart, and neither does this.
            if (statusOf(e) !== 404) throw e;
        }
        if (!values?._hid) throw new Error(`The e-mail ${hid} could not be read in this tenant`);
        return readMailRecord(values);
    }

    /** The outgoing mail a mailbox already holds under a Message-ID — a re-run after a reclaim. */
    public async outgoing(messageId: string, mailbox: string): Promise<IMailRecord | undefined> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailMessageId: { $eq: messageId }, mailDirection: { $eq: "out" }, mailMailbox: { $eq: mailbox } }, 1));
        return found.data[0] ? readMailRecord(found.data[0]) : undefined;
    }

    /** The mails of the tenant under any of these Message-IDs, from every mailbox — asked in slices,
     *  so the filter stays well inside a request line however many ids there are. */
    public async mailsByMessageIds(messageIds: string[]): Promise<IMailRecord[]> {
        const found: IMailRecord[] = [];
        for (let start = 0; start < messageIds.length; start += IDS_PER_QUERY) {
            const slice = messageIds.slice(start, start + IDS_PER_QUERY);
            const page = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailMessageId: { $in: slice } }, LIST_LIMIT));
            found.push(...page.data.map(readMailRecord));
        }
        return found;
    }

    /** The mails of a tenant stored without a text that have a copy on a mail server, oldest first. */
    public async mailsWithoutText(tenant: string | null): Promise<IMailRecord[]> {
        const found: IMailRecord[] = [];
        const fields = { mailText: { $exists: false }, mailImapFolder: { $exists: true } };
        for (let skip = 0; ; skip += PAGE) {
            const page = await this._content.listRaw<IValues>(BUNDLE, "mail", { ...where(fields, PAGE), sort: JSON.stringify({ createdAt: 1 }), skip }, { tenant });
            found.push(...page.data.map(readMailRecord));
            // `length` is the total the filter matches; a short page is the last one either way.
            if (page.data.length < PAGE || skip + page.data.length >= page.length) return found;
        }
    }

    /** The mail stored for one place on the server. */
    public async mailByImapKey(imapKey: string): Promise<IMailRecord | undefined> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailImapKey: { $eq: imapKey } }, 1));
        return found.data[0] ? readMailRecord(found.data[0]) : undefined;
    }

    /** Mails that answer `messageId` — the replies that arrived before it did, and the ones already linked. */
    public async repliesTo(messageId: string): Promise<IMailRecord[]> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailInReplyTo: { $eq: messageId } }, LIST_LIMIT));
        return found.data.map(readMailRecord);
    }

    /** Mails that name `messageId` among their References. */
    public async referencing(messageId: string): Promise<IMailRecord[]> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailReferences: { $in: [messageId] } }, LIST_LIMIT));
        return found.data.map(readMailRecord);
    }

    /** The mails of a conversation. */
    public async mailsOfThread(thread: string): Promise<IMailRecord[]> {
        const found = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailThread: { $eq: thread } }, LIST_LIMIT));
        return found.data.map(readMailRecord);
    }

    /** A conversation's dates, to widen them for a mail that joins it. */
    public async threadDates(thread: string): Promise<{ first?: string; last?: string }> {
        const values = await this._content.getRaw<IValues>(thread).catch(() => undefined);
        return { first: text(values?.threadFirstDate), last: text(values?.threadLastDate) };
    }

    /** A conversation whose mails all moved into another one. */
    public async deleteThread(thread: string): Promise<void> {
        await this._content.deleteRaw<IValues>(thread);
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
     * Whether a mailbox belongs to the job's tenant. Either may leave the tenant unnamed — a job
     * without one runs in the default tenant, a mailbox without one belongs to it — and only then
     * is the default tenant looked up.
     */
    private async _ofTenant(mailbox: IMailbox, tenant: string | undefined): Promise<boolean> {
        const job = tenant ?? currentTenant();
        if (mailbox.tenant === job) return true;
        if (mailbox.tenant !== undefined && job !== undefined) return false;
        const fallback = await this.defaultTenant();
        return fallback !== undefined && (mailbox.tenant ?? fallback) === (job ?? fallback);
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
