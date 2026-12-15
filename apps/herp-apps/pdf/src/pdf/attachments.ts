/**
 * @file The files a document carries inside it (embedded files), as the
 * createPdf node takes them from a workflow: name, content as UTF-8 text or as
 * base64, mime type, and how the file relates to the document (PDF/A-3's
 * AFRelationship). A wrong entry fails the node with a message that names the
 * entry and the field, so a workflow author sees what to fix.
 *
 * The filename is kept to safe ASCII: it is written into the PDF as /F (a byte
 * string) and /UF, and it is what a mail client or a file system shows later.
 */

/** How an embedded file relates to the document (PDF/A-3, ISO 32000-2 AFRelationship). */
export const AF_RELATIONSHIPS = ["Data", "Source", "Alternative", "Supplement", "Unspecified"] as const;

export type AfRelationship = typeof AF_RELATIONSHIPS[number];

export interface IPdfAttachment {
    filename: string;
    data: Buffer;
    /** Lower case, e.g. "text/xml". Written as the /Subtype of the embedded file. */
    mimeType: string;
    description?: string;
    relationship: AfRelationship;
    /** When the file was last changed; the document's date when absent. */
    modDate?: Date;
}

const FILENAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,126}$/;
const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The list a workflow hands in: an array, or the JSON text of one (a text widget stores that). */
function listOf(raw: unknown): unknown[] {
    let value = raw;
    if (typeof raw === "string") {
        try {
            value = JSON.parse(raw);
        } catch {
            value = undefined;
        }
    }
    if (!Array.isArray(value)) throw new Error("attachments must be a list of files");
    return value;
}

function contentOf(entry: Record<string, unknown>, label: string): Buffer {
    const { content, contentBase64 } = entry;
    if (content !== undefined && contentBase64 !== undefined) {
        throw new Error(`${label}: give the content as content or as contentBase64, not both`);
    }
    if (content === undefined && contentBase64 === undefined) {
        throw new Error(`${label}: give the content as content (text) or contentBase64`);
    }
    let data: Buffer;
    if (content !== undefined) {
        if (typeof content !== "string") throw new Error(`${label}: the content must be a text`);
        data = Buffer.from(content, "utf8");
    } else {
        const base64 = typeof contentBase64 === "string" ? contentBase64.replace(/\s+/g, "") : undefined;
        if (base64 === undefined || !BASE64.test(base64)) throw new Error(`${label}: contentBase64 is no valid base64`);
        data = Buffer.from(base64, "base64");
    }
    // An empty file is nearly always an expression that found nothing — an invoice
    // without its XML must not leave the house looking complete.
    if (data.length === 0) throw new Error(`${label}: the content is empty`);
    return data;
}

function attachmentOf(entry: unknown, index: number, seen: Set<string>): IPdfAttachment {
    if (!isRecord(entry)) throw new Error(`attachments[${index}] must be an object`);

    const { filename, mimeType, description, relationship, modDate } = entry;
    if (typeof filename !== "string" || filename.trim().length === 0) {
        throw new Error(`attachments[${index}]: the filename is missing`);
    }
    if (!FILENAME.test(filename)) {
        throw new Error(`attachments[${index}]: the filename "${filename}" may only hold letters A-Z, digits, `
            + "space, dot, dash, underscore and brackets, start with a letter or digit and be at most 127 characters long");
    }
    // Case-insensitive: a file system or a mail client would show both under one name.
    if (seen.has(filename.toLowerCase())) throw new Error(`attachments[${index}]: the filename "${filename}" is used twice`);
    seen.add(filename.toLowerCase());
    const label = `attachments[${index}] (${filename})`;

    const data = contentOf(entry, label);

    if (typeof mimeType !== "string" || mimeType.trim().length === 0) throw new Error(`${label}: the mimeType is missing`);
    if (!MIME_TYPE.test(mimeType.toLowerCase())) {
        throw new Error(`${label}: the mimeType "${mimeType}" is no mime type like text/xml`);
    }

    if (description !== undefined && typeof description !== "string") throw new Error(`${label}: the description must be a text`);

    if (relationship !== undefined && !AF_RELATIONSHIPS.includes(relationship as AfRelationship)) {
        throw new Error(`${label}: the relationship "${String(relationship)}" is none of ${AF_RELATIONSHIPS.join(", ")}`);
    }

    let date: Date | undefined;
    if (modDate !== undefined) {
        date = typeof modDate === "string" ? new Date(modDate) : undefined;
        if (!date || Number.isNaN(date.getTime())) throw new Error(`${label}: the modDate "${String(modDate)}" is no date`);
    }

    return {
        filename,
        data,
        mimeType: mimeType.toLowerCase(),
        ...(description !== undefined && description.length > 0 ? { description } : {}),
        relationship: (relationship as AfRelationship | undefined) ?? "Unspecified",
        ...(date ? { modDate: date } : {}),
    };
}

/** The attachments of a node input; none for an empty input. Throws with a clear message on a wrong entry. */
export function readAttachments(raw: unknown): IPdfAttachment[] {
    if (raw === undefined || raw === null || raw === "") return [];
    const seen = new Set<string>();
    return listOf(raw).map((entry, index) => attachmentOf(entry, index, seen));
}
