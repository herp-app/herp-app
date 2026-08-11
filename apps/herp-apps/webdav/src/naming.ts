/**
 * Naming rules of the WebDAV virtual filesystem — pure functions.
 *
 * Record folders need names that are (a) legal on every client OS and
 * (b) unique within their parent collection. Folder names are the plain
 * (sanitized) labels; ONLY when several entries of one listing produce
 * the same name do ALL colliding entries get a short discriminator suffix
 * (`ACME [a3f9c2]`) — order-independent, so a re-sorted listing can never
 * silently swap which record a plain path addresses. Suffixed names from
 * older paths keep resolving via the suffix.
 */

/** Characters Windows forbids in path segments (superset of macOS/Linux). */
const ILLEGAL_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
/** Windows also rejects segments ending in a dot or space. */
const TRAILING_JUNK = /[. ]+$/;

const MAX_SEGMENT_LENGTH = 120;
const SHORT_ID_LENGTH = 6;

/** Make a label safe as a path segment on Windows/macOS/Linux. Names are
 *  canonicalised to Unicode NFC so they compare equal to the request path —
 *  macOS sends decomposed (NFD) segments (ä → a + combining ¨), the DB
 *  stores precomposed (NFC); without this every umlaut folder 404s. */
export function sanitizeSegment(label: string): string {
    const cleaned = label
        .normalize("NFC")
        .replace(ILLEGAL_CHARS, "_")
        .replace(TRAILING_JUNK, "")
        .trim();
    return cleaned.slice(0, MAX_SEGMENT_LENGTH).replace(TRAILING_JUNK, "");
}

/** Short, stable id suffix from a hid ("Content__his__order.68…9c2" → "…9c2" tail). */
export function shortId(hid: string): string {
    const objectId = hid.includes(".") ? hid.slice(hid.lastIndexOf(".") + 1) : hid;
    return objectId.slice(-SHORT_ID_LENGTH);
}

/** Folder name of a record: the sanitized label (fallback when empty) —
 *  plain, no suffix; per-listing uniqueness is {@link dedupeNames}' job. */
export function recordFolderName(label: string, fallback: string): string {
    return sanitizeSegment(label) || sanitizeSegment(fallback) || "record";
}

/**
 * Assign unique folder names within one listing. Non-colliding entries
 * keep their plain base name; ALL entries sharing a base get their
 * discriminator suffix appended — deterministic regardless of listing
 * order (a plain name must never switch records between two requests).
 */
export function dedupeNames<K>(entries: Array<{ key: K; base: string; suffix: string }>): Map<K, string> {
    const baseCounts = new Map<string, number>();
    for (const entry of entries) {
        const base = entry.base.toLowerCase();
        baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1);
    }

    const names = new Map<K, string>();
    const used = new Set<string>();
    for (const entry of entries) {
        let name = (baseCounts.get(entry.base.toLowerCase()) ?? 0) > 1 ? `${entry.base} [${entry.suffix}]` : entry.base;
        // Degenerate case (same base AND suffix, e.g. one record referenced
        // twice in the same field): grow until unique.
        while (used.has(name.toLowerCase())) name = `${name} [${entry.suffix}]`;
        used.add(name.toLowerCase());
        names.set(entry.key, name);
    }
    return names;
}

/** The short-id suffix of a folder name, when present ("… [a3f9c2]"). */
export function suffixOfFolderName(name: string): string | undefined {
    const match = /\[([a-f0-9]{4,24})\]$/.exec(name.trim());
    return match ? match[1] : undefined;
}

/** True when a folder name addresses the given record — exact (deduped)
 *  name, or the short-id suffix of an older/suffixed path. */
export function folderNameMatchesRecord(name: string, hid: string, generatedName: string): boolean {
    if (name === generatedName) return true;
    const suffix = suffixOfFolderName(name);
    if (suffix && hid) return shortId(hid).endsWith(suffix) || suffix.endsWith(shortId(hid));
    return false;
}

/**
 * De-duplicate asset filenames within one folder: the first occurrence keeps
 * the plain filename, further ones get the short-id suffix before the
 * extension ("layout.eps" → "layout [a3f9c2].eps").
 */
export function dedupeFilenames(files: Array<{ hid: string; filename: string }>): Map<string, string> {
    const seen = new Set<string>();
    const names = new Map<string, string>();
    for (const file of files) {
        const base = sanitizeSegment(file.filename) || `file [${shortId(file.hid)}]`;
        let name = base;
        if (seen.has(name.toLowerCase())) {
            const dot = base.lastIndexOf(".");
            name = dot > 0
                ? `${base.slice(0, dot)} [${shortId(file.hid)}]${base.slice(dot)}`
                : `${base} [${shortId(file.hid)}]`;
        }
        seen.add(name.toLowerCase());
        names.set(file.hid, name);
    }
    return names;
}

/**
 * Resolve the `{{index}}` token of a reference-level label template (the
 * 1-based position within the reference list) BEFORE herp-expression
 * resolution — `{{index}}` is positional, not the global `{{index(name)}}`
 * counter expression (which must never run here: labelling is read-only).
 */
export function replaceIndexToken(template: string, index: number): string {
    return template.replace(/\{\{\s*index\s*\}\}/g, String(index + 1));
}

/** File extension without the dot, lowercase ("" when none). */
export function extensionOf(filename: string): string {
    const dot = filename.lastIndexOf(".");
    return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}
