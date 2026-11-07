import { createHash } from "node:crypto";
import { domainToASCII } from "node:url";
import addressparser from "nodemailer/lib/addressparser";

/**
 * @file The header logic of an outgoing mail: its Message-ID, the threading
 * headers of a reply (RFC 5322 §3.6.4), the subject a conversation is filed
 * under, and the recipients a workflow hands in.
 */

/** References kept when a long thread's list is shortened: the first id and the newest ones. */
const MAX_REFERENCES = 11;

/**
 * A Message-ID derived from the send's key: the same key gives the same id, so
 * a node re-run after a reclaim finds the mail it already stored. The right
 * part is the sender's domain, as RFC 5322 asks.
 */
export function messageIdFor(key: string, address: string): string {
    // ASCII (punycode for an umlaut domain), as a header without SMTPUTF8 must be.
    const domain = domainToASCII(address.split("@")[1]?.trim() ?? "") || "localhost";
    const id = createHash("sha256").update(key).digest("hex").slice(0, 32);
    return `<${id}@${domain}>`;
}

/** In-Reply-To and References of a reply to `parent`; nothing when the parent has no Message-ID. */
export function replyHeaders(parent: { messageId?: string; inReplyTo?: string; references: string[] }): { inReplyTo?: string; references: string[] } {
    if (!parent.messageId) return { references: [] };
    const before = parent.references.length > 0 ? parent.references : parent.inReplyTo ? [parent.inReplyTo] : [];
    const references = [...before, parent.messageId];
    return {
        inReplyTo: parent.messageId,
        references: references.length > MAX_REFERENCES
            ? [references[0] as string, ...references.slice(-(MAX_REFERENCES - 1))]
            : references,
    };
}

/** Answer and forward markers clients put in front of a subject, in the languages herp is used in. */
const SUBJECT_PREFIX = /^\s*(?:(?:re|aw|antw|sv|fwd?|wg|wtr)(?:\s*\[\d+\])?\s*:\s*)+/i;

/** The subject a conversation is filed under: without "Re:", "AW:", "Fwd:" and the like. */
export function normalizeSubject(subject: string): string {
    return subject.replace(SUBJECT_PREFIX, "").trim();
}

/** One recipient. */
export interface IRecipient {
    name: string;
    address: string;
}

/** Something written like an address, outside quotes. */
const ADDRESS_LIKE = /[^\s@<>",;()]+@[^\s@<>",;()]+/g;

/**
 * The recipients of an input: a comma list ("Name <a@b>, c@d"), one address per
 * line, or a list of such strings. An entry without a usable address is an
 * error that names it — a mail silently missing a recipient is worse than one
 * that does not go out. Addresses separated by spaces only would turn into the
 * first one's display name, so they are refused too.
 */
export function parseRecipients(value: unknown): IRecipient[] {
    const entries = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
    const recipients: IRecipient[] = [];
    for (const entry of entries) {
        if (typeof entry !== "string") throw new Error(`Not a recipient: ${JSON.stringify(entry)}`);
        for (const line of entry.split(/[\r\n]+/)) {
            if (line.trim().length === 0) continue;
            const parsed = addressparser(line, { flatten: true });
            const written = (line.replace(/"(?:[^"\\]|\\.)*"/g, "").match(ADDRESS_LIKE) ?? []).length;
            if (written > parsed.length) throw new Error(`Not an e-mail address: "${line.trim()}"`);
            for (const recipient of parsed) {
                const address = (recipient.address ?? "").trim().toLowerCase();
                if (!/^[^@\s]+@[^@\s]+$/.test(address)) throw new Error(`Not an e-mail address: "${line.trim()}"`);
                recipients.push({ name: recipient.name ?? "", address });
            }
        }
    }
    return recipients;
}
