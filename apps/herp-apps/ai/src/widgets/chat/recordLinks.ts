/**
 * @file The record hids in an answer. The assistant writes the hid of a record it names
 * (`Content__<bundle>__<entity>.<24 hex>`), and the panel shows it as a link that opens the record.
 * In markdown the double underscores of a bare hid would be read as bold, so a bare hid is put into
 * a code span first; the renderer then turns a code span that holds only a record hid into the link.
 * Code spans, code blocks and the target of a markdown link stay as they are. Only record hids
 * count: other hids (an entity, a field) have no record to open.
 */

/** A whole string that is the hid of a record. */
const RECORD_HID = /^Content__[\w-]+?__[\w-]+\.[0-9a-f]{24}$/;

/** A bare record hid in a text: not inside a word or an address, and not the target of a link (`](`). */
const BARE_RECORD_HID = /(?<![\w./:@`-])(?<!\]\()Content__[\w-]+?__[\w-]+\.[0-9a-f]{24}(?![\w-])/g;

/** Code blocks (fenced with ``` or ~~~, open to the end) and code spans; nothing inside them changes. */
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/;

/** Whether the value is the hid of a record. */
export function isRecordHid(value: unknown): value is string {
    return typeof value === "string" && RECORD_HID.test(value);
}

/** The entity name of a record hid, as a short label of its link. */
export function recordTypeLabel(hid: string): string {
    const type = hid.slice(0, hid.lastIndexOf("."));
    const parts = type.split("__");
    return parts.slice(2).join("__");
}

/** The markdown with every bare record hid in a code span. */
export function markRecordHids(markdown: string): string {
    if (!markdown.includes("Content__")) return markdown;
    // Split keeps the code parts at the odd places.
    return markdown
        .split(CODE)
        .map((part, index) => (index % 2 === 1 ? part : part.replace(BARE_RECORD_HID, (hid) => `\`${hid}\``)))
        .join("");
}
