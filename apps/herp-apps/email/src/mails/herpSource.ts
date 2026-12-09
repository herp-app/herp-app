import type { IAsset, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailFrame, IMailTemplate } from "../template/types.js";
import type { IMailAsset } from "../template/images.js";
import type { ITagTerm, ITagVocabularyRecord, ITagVocabularySource } from "../receive/tagVocabulary.js";
import { contentTypeOf, getHid, hidHex, isHidOfType } from "herp-types";
import { currentTenant } from "herp-connect";
import { builtInTemplate } from "../template/builtIn.js";

/**
 * @file The herp side of the mail service: this app's own records (send
 * accounts, templates, mailboxes, mails, threads), the asset bytes a mail
 * inlines or attaches and the date pattern a language's translation sets
 * (`dateInputFormat`). Deliberately all it reads: the record a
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
 *
 * A removed record (soft delete) is still read by its hid. A mail read that way says so in
 * `deleted`, and threadAlive tells whether a conversation can still take mails.
 *
 * The tags of mails are terms of a vocabulary. Vocabularies belong to no tenant: one list serves
 * every tenant. The record is read as content, a term is added and a missing vocabulary created
 * over the core's vocabulary routes (see receive/tagVocabulary.ts).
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
/** The translation key of the short date pattern, the one herp's screens use too. */
const DATE_PATTERN_KEY = "dateInputFormat";

export interface IMailRestClient {
    get<T>(path: string, params?: RestApiQueryString, options?: IReadOptions): Promise<{ data: T }>;
    getBinary(path: string, options?: IReadOptions): Promise<{ data: Buffer; contentType?: string }>;
    post<T>(path: string, content: unknown, options?: IReadOptions): Promise<{ data: T }>;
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
    /** The inbox's highest MODSEQ when its tags were last read (CONDSTORE only); a 64-bit number, hence a string. */
    inboxModseq?: string;
    /** The Sent folder's highest MODSEQ when its tags were last read. */
    sentModseq?: string;
    /**
     * The import rule (rule and tag) the inbox's tags were last read under. Another rule may let in
     * mails the old one left out, so the next pass reads the whole import window once.
     */
    inboxRule?: string;
    /**
     * Inbox UIDs (of inboxUidValidity) the app downloaded once and that a keyword pass must not
     * download again: spam, unreadable or refused mails, and under a rule other than "all" every
     * mail read (it may be deleted in herp later). Written as an IMAP UID set (`1:3,7`).
     */
    inboxRead?: string;
    lastSyncAt?: string;
    lastError?: string;
}

/** The sync state as it is written: every entry named, a cleared one as `null` (left out, it would keep its value). */
export type IMailboxSyncWrite = { [K in keyof IMailboxSync]-?: IMailboxSync[K] | null };

/**
 * Which inbox mails come into herp: all of them, only the ones with one tag (an IMAP keyword), or
 * only the ones with any tag.
 */
export type ImportRule = "all" | "keyword" | "anyKeyword";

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
    /** Which inbox mails come in (see ImportRule). */
    importRule: ImportRule;
    /** The tag the rule "keyword" asks for: the key of a term of the vocabulary "mailTags". */
    importTag?: string;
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
    /** Removed in herp (soft delete). A read by hid still finds such a record, a list does not. */
    deleted: boolean;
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
/** The type of a mail hid. */
export const MAIL_TYPE = contentTypeOf(BUNDLE, "mail");
/** The type of an asset hid. */
const ASSET_TYPE = contentTypeOf("system", "assets");

/** Fields of `emailTemplate` (see config/fields/emailTemplate/). */
const TEMPLATE_DOCUMENT = "templateDocument";
const TEMPLATE_KEY = "templateKey";
const TEMPLATE_ACTIVE = "templateActive";

/** The tenants entity; it belongs to no tenant, and its oldest record is the installation's default tenant. */
const TENANTS = { bundle: "system", entity: "tenants" };

/** The vocabularies entity; it belongs to no tenant. */
const VOCABULARIES = { bundle: "system", entity: "vocabularies" };

/** Fields of `mailbox`. */
const MAILBOX_KEY = "mailboxKey";
const MAILBOX_ACTIVE = "mailboxActive";
const MAILBOX_RECEIVE = "mailboxReceive";
const MAILBOX_IMPORT_RULE = "mailboxImportRule";
/** A vocabulary field on the tags' vocabulary: it holds the term's key. */
const MAILBOX_IMPORT_TAG = "mailboxImportKeyword";

/** The secret fields of `mailbox` and `sendAccount`. A read shows only their status. */
const MAILBOX_PASSWORD = "mailboxPassword";
const SEND_ACCOUNT_PASSWORD = "sendAccountPassword";

/** Records a query hands back at most — mailboxes of a tenant, mails of a thread, tenants. */
const LIST_LIMIT = 1000;

/** Records per page of a listing read to its end; the core caps a page at 500. */
const PAGE = 500;

/** Message-IDs (or IMAP keys) per lookup: a GET carries its filter in the query string, which servers cap. */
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
    return getHid(value) || undefined;
}

function securityOf(value: unknown, fallback: MailSecurity): MailSecurity {
    return value === "tls" || value === "starttls" || value === "none" ? value : fallback;
}

/** The import rule of a record; a missing or unknown one imports all mails, the field's default. */
function importRuleOf(value: unknown): ImportRule {
    return value === "keyword" || value === "anyKeyword" ? value : "all";
}

/** The terms of a vocabulary record: key -> label and active flag. */
function termsOf(value: unknown): Record<string, ITagTerm> {
    const terms: Record<string, ITagTerm> = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return terms;
    for (const [key, term] of Object.entries(value as Record<string, unknown>)) {
        if (!term || typeof term !== "object") continue;
        const { label, active } = term as { label?: unknown; active?: unknown };
        terms[key] = { ...(typeof label === "string" ? { label } : {}), ...(typeof active === "boolean" ? { active } : {}) };
    }
    return terms;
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
        importRule: importRuleOf(record[MAILBOX_IMPORT_RULE]),
        importTag: text(record[MAILBOX_IMPORT_TAG]),
        sync: {
            inboxUidValidity: text(sync.inboxUidValidity),
            inboxLastUid: numberOf(sync.inboxLastUid),
            sentFolder: text(sync.sentFolder),
            sentUidValidity: text(sync.sentUidValidity),
            sentLastUid: numberOf(sync.sentLastUid),
            inboxModseq: text(sync.inboxModseq),
            sentModseq: text(sync.sentModseq),
            inboxRule: text(sync.inboxRule),
            inboxRead: text(sync.inboxRead),
            lastSyncAt: text(sync.lastSyncAt),
            lastError: text(sync.lastError),
        },
        tenant: hidOf(record.tenant),
    };
}

function assetId(hid: string): string {
    return isHidOfType(hid, ASSET_TYPE) ? hidHex(hid) : hid;
}

/** Fields of a user record no template may read. */
const USER_HIDDEN = ["password"];

/** A list of blocks as a document may hold it: an array, or nothing. */
function blockList(value: unknown): boolean {
    return value === undefined || Array.isArray(value);
}

/** A stored template document: parsed when it travelled as text (the textarea, hand-edited yml). */
function readDocument<T>(value: unknown): T | undefined {
    let parsed: unknown = value;
    if (typeof value === "string") {
        try {
            parsed = JSON.parse(value);
        } catch {
            return undefined;
        }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as T;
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
        deleted: values.deleted === true,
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

export class HerpMailSource implements ITagVocabularySource {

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
        const template = readDocument<IMailTemplate>(record[TEMPLATE_DOCUMENT]);
        if (!template) throw new Error(`E-mail template ${name} carries no readable template document`);
        // Told apart on purpose: broken JSON is a different mistake from a document that parses
        // but has nothing to send.
        if (!Array.isArray(template.blocks)) throw new Error(`E-mail template ${name} has no blocks`);
        if (!blockList(template.after)) throw new Error(`E-mail template ${name} has an "after" that is no list of blocks`);
        return template;
    }

    /**
     * The frame of a key in the tenant, else the default tenant's; nothing when neither has one.
     * A frame that does not read is an error, not a missing frame: every mail of the tenant
     * would go out without its signature.
     */
    public async frame(key: string, tenant?: string): Promise<IMailFrame | undefined> {
        const record = await this._templateByKey(key, tenant);
        if (!record) return undefined;
        const frame = readDocument<IMailFrame>(record[TEMPLATE_DOCUMENT]);
        if (!frame) throw new Error(`E-mail frame "${key}" carries no readable template document`);
        if (!blockList(frame.header) || !blockList(frame.footer)) {
            throw new Error(`E-mail frame "${key}" has a header or footer that is no list of blocks`);
        }
        return frame;
    }

    /**
     * The record of a tenant for the templates' `tenant` scope (its name, its logo): the one named,
     * else the job's, else the default tenant. Nothing when it cannot be read — a mail is not held
     * back for its signature.
     */
    public async tenantRecord(tenant?: string): Promise<IValues | undefined> {
        const hid = tenant ?? currentTenant() ?? await this.defaultTenant();
        if (!hid) return undefined;
        return this._content.getRaw<IValues>(hid, undefined, { tenant: null }).catch(() => undefined);
    }

    /** A user's record for the templates' `currentUser` scope (the name, the avatar), without the password. */
    public async user(hid: string): Promise<IValues | undefined> {
        const record = await this._content.getRaw<IValues>(hid, undefined, { tenant: null }).catch(() => undefined);
        if (!record) return undefined;
        const visible: IValues = { ...record };
        for (const field of USER_HIDDEN) delete visible[field];
        return visible;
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
        if (!isHidOfType(hid, MAIL_TYPE)) throw new Error(`${hid} is no e-mail`);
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

    /** The mails stored for these places on the server, asked in slices like the Message-IDs. */
    public async mailsByImapKeys(imapKeys: string[]): Promise<IMailRecord[]> {
        const found: IMailRecord[] = [];
        for (let start = 0; start < imapKeys.length; start += IDS_PER_QUERY) {
            const slice = imapKeys.slice(start, start + IDS_PER_QUERY);
            const page = await this._content.listRaw<IValues>(BUNDLE, "mail", where({ mailImapKey: { $in: slice } }, LIST_LIMIT));
            found.push(...page.data.map(readMailRecord));
        }
        return found;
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

    /**
     * Whether a conversation can still take mails: it exists and was not removed. A removed
     * conversation (soft delete, for example by the cleanup) is still read by its hid, so the flag
     * decides. Errors other than a 404 are passed on.
     */
    public async threadAlive(thread: string): Promise<boolean> {
        try {
            const values = await this._content.getRaw<IValues>(thread);
            return Boolean(values?._hid) && values.deleted !== true;
        } catch (e) {
            if (statusOf(e) === 404) return false;
            throw e;
        }
    }

    /** What people and workflows set on a conversation: its category and its assignees (user hids). */
    public async threadPeople(thread: string): Promise<{ category?: string; assignees: string[] }> {
        const values = await this._content.getRaw<IValues>(thread).catch(() => undefined);
        const assignees = Array.isArray(values?.threadAssignees)
            ? values.threadAssignees.map((entry) => getHid(entry)).filter((hid): hid is string => typeof hid === "string" && hid.length > 0)
            : [];
        return { category: text(values?.threadCategory), assignees };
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
    /** The translation's `dateInputFormat` of a language; undefined when it is unset or unreadable. */
    public async datePattern(language: string): Promise<string | undefined> {
        try {
            const { data } = await this._rest.get<{ strings?: Record<string, unknown> }>(`/translations/${encodeURIComponent(language)}`);
            const value = data?.strings?.[DATE_PATTERN_KEY];
            // An untranslated key reads as the key itself.
            if (typeof value !== "string" || value.trim() === "" || value === DATE_PATTERN_KEY) return undefined;
            return value.trim();
        } catch {
            // A language without a translation answers with an error: the mail takes the default.
            return undefined;
        }
    }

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

    /** A vocabulary by its name, with its terms; undefined when there is none. */
    public async vocabulary(name: string): Promise<ITagVocabularyRecord | undefined> {
        const found = await this._content.listRaw<IValues>(VOCABULARIES.bundle, VOCABULARIES.entity, where({ name: { $eq: name } }, 1), { tenant: null });
        const record = found.data[0];
        return record ? { hid: String(record._hid), terms: termsOf(record.terms) } : undefined;
    }

    /** Creates an empty vocabulary. The core refuses a name that is taken. */
    public async createVocabulary(name: string, label: string): Promise<ITagVocabularyRecord> {
        const { data } = await this._rest.post<{ hid?: unknown; terms?: unknown }>("/vocabularies", { name, label });
        return { hid: String(data.hid ?? ""), terms: termsOf(data.terms) };
    }

    /**
     * Adds a term with this label and gives back its key. The core makes the key from the label and
     * hands back the existing term when one has this label already (upper or lower case does not
     * matter); it refuses a label whose term was retired.
     */
    public async addVocabularyTerm(vocabulary: string, label: string): Promise<{ key: string; label: string }> {
        const { data } = await this._rest.post<{ key?: unknown; label?: unknown }>(`/vocabularies/${encodeURIComponent(vocabulary)}/terms`, { label });
        if (typeof data.key !== "string" || data.key.length === 0) throw new Error(`The vocabulary "${vocabulary}" gave no key for the term "${label}"`);
        return { key: data.key, label: typeof data.label === "string" ? data.label : label };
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
