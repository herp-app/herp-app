/**
 * Markdown text hygiene shared by the markdown input widget and the renderer.
 *
 * The editor serializes with mdast-util-to-markdown, which writes whitespace it
 * would otherwise lose (a space at the end of a paragraph, say) as a numeric
 * character reference: `&#x20;`. The renderer (markdown-to-jsx) does not decode
 * those, so the reference showed up literally in comments and notes.
 */

const NUMERIC_ENTITY_RE = /&#(x[0-9a-f]+|[0-9]+);/gi;
// Markup characters stay encoded: decoding them before parsing would turn a
// literal "<" of the text into a tag.
const KEEP_ENCODED = new Set(["<", ">", "&"]);

/** Decode numeric character references (`&#x20;`, `&#32;`) except the markup characters. */
export function decodeNumericEntities(text: string): string {
    return text.replace(NUMERIC_ENTITY_RE, (match, code: string) => {
        const codePoint = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
        if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return match;
        const char = String.fromCodePoint(codePoint);
        return KEEP_ENCODED.has(char) ? match : char;
    });
}

/**
 * What the editor hands over, made storable: the whitespace references decoded
 * and line-end whitespace dropped (it carries no meaning — the editor writes a
 * hard break as a backslash, never as two trailing spaces).
 */
export function normalizeEditorMarkdown(markdown: string): string {
    return decodeNumericEntities(markdown).replace(/[ \t]+$/gm, "");
}
