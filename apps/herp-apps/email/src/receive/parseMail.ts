import type { Stream } from "node:stream";
import type { AddressObject, AttachmentStream, HeaderValue, Headers, MessageText } from "mailparser";
import { Readable } from "node:stream";
import { MailParser } from "mailparser";
import { textOfHtml } from "./htmlText.js";

/**
 * @file Reads a raw message as it comes from the IMAP server — headers, text,
 * html and the list of attachments — without ever holding an attachment in
 * memory: each one streams past and is drained, unless the caller takes it.
 * A mail that came as html alone gets its text from the html. The spam flag a
 * filter on the server set (X-Spam-Flag: YES) is read too: such a mail does not
 * come into herp.
 * The order of the attachments is the parser's, so the index a list hands
 * out is the index a later download asks for.
 */

/** One attachment of a mail, as the list shows it. */
export interface IAttachmentInfo {
    /** Position among all attachments of the mail, inline ones included. */
    index: number;
    filename: string;
    contentType: string;
    size: number;
    /** An inline part of the html (a logo, a signature picture), not a file the sender attached. */
    inline: boolean;
    /** The Content-ID without its angle brackets — what a `cid:` link in the html names. */
    cid?: string;
}

/** A received message as the app stores it. */
export interface IParsedMail {
    messageId?: string;
    inReplyTo?: string;
    references: string[];
    subject?: string;
    date?: Date;
    from?: { address: string; name?: string };
    /** The addresses of the Reply-To header — where the sender wants answers to go; empty without one. */
    replyTo: string[];
    to: string[];
    cc: string[];
    bcc: string[];
    /** The text part — or, for a mail that came as html alone, the text of its html. */
    text?: string;
    html?: string;
    attachments: IAttachmentInfo[];
    /** True when a spam filter on the way marked the mail as spam (the header X-Spam-Flag: YES). */
    spamFlag?: boolean;
}

/** What a caller does with one attachment: let it pass, take it (and keep reading), or stop reading. */
export type AttachmentDecision = "skip" | "taken" | "stop";

/** Decides on one attachment; a taken one is consumed by the caller before the promise settles. */
export type AttachmentHandler = (info: IAttachmentInfo, content: Readable) => Promise<AttachmentDecision>;

/** The Message-ID tokens of a header, in order and with their angle brackets. */
export function messageIds(value: HeaderValue | undefined): string[] {
    const raw = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
    return raw.match(/<[^<>\s]+>/g) ?? [];
}

function addressObjects(value: HeaderValue | undefined): AddressObject[] {
    const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
    return list.filter((entry): entry is AddressObject => typeof entry === "object" && entry !== null && "value" in entry);
}

/** The addresses of an address header, groups flattened, lower-cased. */
function addressesOf(value: HeaderValue | undefined): Array<{ address: string; name?: string }> {
    const out: Array<{ address: string; name?: string }> = [];
    const visit = (entries: AddressObject["value"]) => {
        for (const entry of entries) {
            if (entry.group) visit(entry.group);
            else if (entry.address) out.push({ address: entry.address.toLowerCase(), ...(entry.name ? { name: entry.name } : {}) });
        }
    };
    for (const object of addressObjects(value)) visit(object.value);
    return out;
}

function stringOf(value: HeaderValue | undefined): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/** Whether an X-Spam-Flag header says YES; a filter that ran twice may have added it twice. */
function isSpamFlag(value: HeaderValue | undefined): boolean {
    const values = Array.isArray(value) ? value : [value];
    return values.some((entry) => typeof entry === "string" && entry.trim().toUpperCase() === "YES");
}

/** An attachment's content as the readable stream it is (the typings only promise a Stream). */
function readableOf(stream: Stream): Readable {
    if (stream instanceof Readable) return stream;
    throw new Error("The mail parser handed over an attachment that cannot be read");
}

/** Drains a stream that nobody reads, so the parser moves on. */
function drain(content: Readable): Promise<number> {
    return new Promise((resolve, reject) => {
        let size = 0;
        content.on("data", (chunk: Buffer) => { size += chunk.length; });
        content.once("end", () => resolve(size));
        content.once("error", reject);
    });
}

/**
 * Reads a message from its source. `onAttachment` decides per attachment; without one every
 * attachment is only counted. "stop" ends reading right there — the result then holds what was
 * read so far, which a caller that wanted one attachment does not need.
 */
export function parseMail(source: Readable, onAttachment?: AttachmentHandler): Promise<IParsedMail> {
    return new Promise((resolve, reject) => {
        // Inline images stay `cid:` links (no data urls in a stored html), and nothing is turned into
        // links that was not one.
        const parser = new MailParser({ skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
        const mail: IParsedMail = { references: [], replyTo: [], to: [], cc: [], bcc: [], attachments: [] };
        let settled = false;
        /** The attachment streaming right now: a failure of the source ends it too, or its reader waits forever. */
        let current: Readable | undefined;
        /** Ends reading: nothing the parser still holds is handed on, and the result is not touched again. */
        const halt = (error?: Error) => {
            current?.destroy(error);
            source.unpipe(parser);
            source.destroy();
            parser.destroy();
        };
        const finish = (error?: unknown) => {
            if (settled) return;
            settled = true;
            if (error) {
                const failure = error instanceof Error ? error : new Error(String(error));
                halt(failure);
                reject(failure);
            } else {
                resolve(mail);
            }
        };

        parser.on("headers", (headers: Headers) => {
            mail.messageId = messageIds(headers.get("message-id"))[0];
            mail.inReplyTo = messageIds(headers.get("in-reply-to"))[0];
            mail.references = messageIds(headers.get("references"));
            mail.subject = stringOf(headers.get("subject"));
            const date = headers.get("date");
            mail.date = date instanceof Date && !Number.isNaN(date.getTime()) ? date : undefined;
            mail.from = addressesOf(headers.get("from"))[0];
            mail.replyTo = addressesOf(headers.get("reply-to")).map((entry) => entry.address);
            mail.to = addressesOf(headers.get("to")).map((entry) => entry.address);
            mail.cc = addressesOf(headers.get("cc")).map((entry) => entry.address);
            mail.bcc = addressesOf(headers.get("bcc")).map((entry) => entry.address);
            // Set only on a spam mail: a mail without it reads as before.
            if (isSpamFlag(headers.get("x-spam-flag"))) mail.spamFlag = true;
        });

        parser.on("data", (data: AttachmentStream | MessageText) => {
            if (settled) {
                // What the parser still held after a stop: let it go, read nothing more.
                if (data.type === "attachment") data.release();
                return;
            }
            if (data.type === "text") {
                mail.html = typeof data.html === "string" ? data.html : undefined;
                mail.text = typeof data.text === "string" && data.text.trim().length > 0 ? data.text : textOfHtml(mail.html);
                return;
            }
            const info: IAttachmentInfo = {
                index: mail.attachments.length,
                filename: data.filename && data.filename.trim().length > 0 ? data.filename.trim() : `attachment-${mail.attachments.length + 1}`,
                contentType: data.contentType || "application/octet-stream",
                size: 0,
                inline: data.related === true,
                ...(data.cid ? { cid: data.cid } : {}),
            };
            mail.attachments.push(info);
            let decided: Promise<AttachmentDecision>;
            let content: Readable;
            try {
                content = readableOf(data.content);
                // Ended with an error by a failing source while nobody reads it, an unheard error would end
                // the process; a reader that listens still gets it.
                content.on("error", () => undefined);
                current = content;
                decided = onAttachment ? onAttachment(info, content) : Promise.resolve<AttachmentDecision>("skip");
            } catch (error) {
                finish(error);
                return;
            }
            decided
                .then(async (decision) => {
                    if (decision === "skip") info.size = await drain(content);
                    current = undefined;
                    data.release();
                    if (decision === "stop" && !settled) {
                        settled = true;
                        halt();
                        resolve(mail);
                    }
                })
                .catch((error: unknown) => finish(error));
        });

        // mailparser reports some problems and reads on — html it cannot turn into text, a charset it
        // cannot decode. Only a parser that closes without reaching the end failed; then with the
        // first problem it reported. `on`, not `once`: an error without a listener ends the process.
        let problem: Error | undefined;
        parser.on("error", (error: unknown) => { problem ??= error instanceof Error ? error : new Error(String(error)); });
        parser.once("end", () => finish());
        parser.once("close", () => finish(problem ?? new Error("The mail could not be read to its end")));
        source.on("error", (error: unknown) => finish(error));
        source.pipe(parser);
    });
}

/** The file names of the attachments a person sent — inline pictures of the html left out. */
export function attachmentNames(attachments: IAttachmentInfo[]): string | undefined {
    const names = attachments.filter((attachment) => !attachment.inline).map((attachment) => attachment.filename);
    return names.length > 0 ? names.join(", ") : undefined;
}
