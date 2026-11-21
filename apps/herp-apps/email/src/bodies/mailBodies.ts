import type { Readable } from "node:stream";
import type { HerpMailSource } from "../mails/herpSource.js";
import type { AttachmentHandler, IParsedMail } from "../receive/parseMail.js";
import { MailGoneError } from "../attachments/mailGone.js";

/**
 * @file A mail's html as herp shows it, read live from the mail server: the html part with its
 * inline pictures (the `cid:` links of a signature logo) written in as data URIs — an `<img>` in
 * the sandboxed frame the widget draws cannot ask the app for them. Nothing of it is stored in
 * herp: timelines and the full-text index stay with the text, and the mails received before have
 * their html too. A mail never changes at its place on the server, so what was read is kept in
 * this process for a while, bounded in size. The mail record is read on every request all the
 * same, in the tenant asked — the cache answers nobody the record would not.
 *
 * A mail without a copy on a server (sent by herp, not yet found in the Sent folder), or one the
 * server no longer has, shows the html herp stored when it sent it, if any. For a gone mail the
 * answer says `gone: true`, so the widget can tell it; a gone mail without stored html fails with
 * the MailGoneError (the route answers 410).
 */

/** What the widget gets. */
export interface IMailBody {
    /** The html with its pictures written in; undefined for a mail without html, or one too large to show. */
    html?: string;
    /** True when the mail is gone from its server and the html is the one herp stored. */
    gone?: boolean;
}

/** Reads a stored mail from its server; `onAttachment` decides on each attachment on the way (MailAttachments.read). */
export type MailReader = (mail: string, tenant: string | undefined, onAttachment: AttachmentHandler) => Promise<IParsedMail>;

/** Html shown at most; a larger one is left to the mail program, herp shows the text. */
const MAX_HTML = 2_000_000;
/** An inline picture written in at most, and all of one mail's together; larger ones stay `cid:` links, which show nothing. */
const MAX_PICTURE = 2 * 1024 * 1024;
const MAX_PICTURES = 8 * 1024 * 1024;
/** Characters of html the cache keeps at most; the ones unused longest go first. */
const MAX_CACHE = 64 * 1024 * 1024;

/**
 * A `cid:` link as mailparser matches it, and inside CSS as well: a background picture in a style
 * attribute reads `url(&quot;cid:…&quot;)` or `url(cid:…)`, so the Content-ID also ends at `&`,
 * `)` and `;`, characters no Content-ID of a picture has.
 */
const CID_LINK = /\bcid:([^'"\s&);<>]{1,256})/g;
/** A picture type that may name a data URI. */
const PICTURE_TYPE = /^image\/[a-z0-9.+-]+$/i;

/** The bytes of a stream when there are at most `max` of them; it is read to its end either way, so the parser moves on. */
async function bytesUpTo(content: Readable, max: number): Promise<Buffer | undefined> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of content) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        size += bytes.length;
        if (size <= max) chunks.push(bytes);
    }
    return size <= max ? Buffer.concat(chunks) : undefined;
}

/** Stored html worth showing. */
function htmlOf(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 && value.length <= MAX_HTML ? value : undefined;
}

/** Bodies by mail and place, the ones unused longest dropped first; a read that failed is not kept. */
class BodyCache {
    private readonly _entries = new Map<string, { body: Promise<IMailBody>; size: number }>();
    private _size = 0;

    constructor(private readonly _max: number) {}

    public get(key: string, load: () => Promise<IMailBody>): Promise<IMailBody> {
        const hit = this._entries.get(key);
        if (hit) {
            // Set anew: the entry moves to the young end.
            this._entries.delete(key);
            this._entries.set(key, hit);
            return hit.body;
        }
        const entry = { body: load(), size: 0 };
        this._entries.set(key, entry);
        entry.body.then((body) => {
            if (this._entries.get(key) !== entry) return;
            entry.size = body.html?.length ?? 0;
            this._size += entry.size;
            this._trim();
        }, () => {
            if (this._entries.get(key) === entry) this._entries.delete(key);
        });
        return entry.body;
    }

    private _trim(): void {
        for (const [key, entry] of this._entries) {
            if (this._size <= this._max) return;
            this._entries.delete(key);
            this._size -= entry.size;
        }
    }
}

export class MailBodies {

    private readonly _cache: BodyCache;

    constructor(private readonly _source: Pick<HerpMailSource, "mail">, private readonly _read: MailReader, maxCache = MAX_CACHE) {
        this._cache = new BodyCache(maxCache);
    }

    /** The html of a mail in a tenant; throws when the mail cannot be read there, or neither the server nor herp has its html. */
    public async body(hid: string, tenant?: string): Promise<IMailBody> {
        const mail = await this._source.mail(hid, tenant);
        const stored = htmlOf(mail.values.mailHtml);
        if (!mail.imapKey) return stored ? { html: stored } : {};
        try {
            return await this._cache.get(`${hid}|${mail.imapKey}`, () => this._fromServer(hid, tenant));
        } catch (e) {
            if (!stored) throw e;
            return e instanceof MailGoneError ? { html: stored, gone: true } : { html: stored };
        }
    }


    /** Reads the mail once: the html, and the inline pictures it names on the way. */
    private async _fromServer(hid: string, tenant: string | undefined): Promise<IMailBody> {
        const pictures = new Map<string, string>();
        let budget = MAX_PICTURES;
        const parsed = await this._read(hid, tenant, async (info, content) => {
            if (!info.cid || !PICTURE_TYPE.test(info.contentType) || budget <= 0) return "skip";
            const bytes = await bytesUpTo(content, Math.min(MAX_PICTURE, budget));
            if (bytes) {
                budget -= bytes.length;
                pictures.set(info.cid, `data:${info.contentType.toLowerCase()};base64,${bytes.toString("base64")}`);
            }
            return "taken";
        });
        const html = htmlOf(parsed.html);
        if (!html) return {};
        return { html: html.replace(CID_LINK, (link, cid: string) => pictures.get(cid) ?? link) };
    }
}
