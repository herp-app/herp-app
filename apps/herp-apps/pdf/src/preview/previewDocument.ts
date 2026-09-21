/**
 * The document html as the preview widget shows it: the SAME html the pdf is
 * printed from, reshaped for a shadow root.
 *
 * A shadow root has no `html` and `body`, and no printed page: the renderer's
 * `html, body` rules would match nothing and the `@page` rules nothing either.
 * So the body becomes a `.page` sheet sized and padded like the printed page,
 * and the document's own selectors on `html`/`body` are pointed at it. The
 * pagination itself stays the pdf's — the preview is one continuous sheet.
 */

export interface IPreviewDocument {
    /** Styles for the shadow root. */
    css: string;
    /** The body's markup, wrapped in the `.page` sheet. */
    markup: string;
}

/** Sheet width per page size keyword; an unknown size falls back to A4. */
const PAGE_WIDTHS: Record<string, string> = { A4: "210mm", A5: "148mm", A3: "297mm", LETTER: "216mm", LEGAL: "216mm" };

function pageWidth(css: string): string {
    const size = /@page\s*\{[^}]*?size:\s*([^;]+);/s.exec(css)?.[1]?.trim() ?? "A4";
    const [first] = size.split(/\s+/);
    if (first && /^\d+(\.\d+)?(mm|cm|in|px)$/.test(first)) return first;
    return PAGE_WIDTHS[(first ?? "A4").toUpperCase()] ?? PAGE_WIDTHS.A4 ?? "210mm";
}

/** The `@page { margin: … }` of the document, as the sheet's padding. */
function pageMargin(css: string): string {
    return /@page\s*\{[^}]*?margin:\s*([^;]+);/s.exec(css)?.[1]?.trim() ?? "20mm";
}

/** The first page's own top margin (`@page :first`), if the document sets one. */
function firstPageTop(css: string): string | undefined {
    return /@page\s*:first\s*\{[^}]*?margin-top:\s*([^;]+);/s.exec(css)?.[1]?.trim();
}

/**
 * Removes `@page` blocks — including their nested margin boxes — which only a
 * printing browser understands; in a shadow root they are noise at best.
 */
function withoutPageRules(css: string): string {
    let out = "";
    let index = 0;
    while (index < css.length) {
        const start = css.indexOf("@page", index);
        if (start === -1) {
            out += css.slice(index);
            break;
        }
        out += css.slice(index, start);
        const open = css.indexOf("{", start);
        if (open === -1) break;
        let depth = 1;
        let cursor = open + 1;
        while (cursor < css.length && depth > 0) {
            if (css[cursor] === "{") depth += 1;
            else if (css[cursor] === "}") depth -= 1;
            cursor += 1;
        }
        index = cursor;
    }
    return out;
}

/**
 * @param letterhead page 1's stationery as an image URI — laid under the sheet
 *        at the sheet's full width, so the document sits on it exactly as it
 *        will on the printed first page.
 */
export function previewDocument(html: string, letterhead?: string): IPreviewDocument {
    const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1] ?? "").join("\n");
    const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html;

    const css = withoutPageRules(styles)
        // The document's page-level selectors address the sheet in the shadow root.
        .replace(/(^|[\s,}])html\s*,\s*body(?=\s*[{,])/g, "$1.page")
        .replace(/(^|[\s,}])body(?=\s*[{,])/g, "$1.page");

    const sheet = `:host { display: block; background: #e6e6e6; padding: 16px; overflow: auto; }
.page { box-sizing: border-box; width: ${pageWidth(styles)}; min-height: 60mm; margin: 0 auto;
    padding: ${pageMargin(styles)}; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25); }
${firstPageTop(styles) ? `.page { padding-top: ${firstPageTop(styles)}; }\n` : ""}${letterhead && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(letterhead)
        ? `.page { background: #fff url("${letterhead}") top left / 100% auto no-repeat; }\n`
        : ""}[data-slot] { outline: 1px dashed rgba(25, 118, 210, 0.55); outline-offset: 1px; border-radius: 2px; cursor: text; }
[data-slot]:empty::before { content: "…"; color: #999; }
[data-slot]:focus { outline: 2px solid #1976d2; background: rgba(25, 118, 210, 0.06); }`;

    return {
        css: `${css}\n${sheet}`,
        // Scripts never run in the preview: the document is data plus the
        // template's markup, and nothing in it has a reason to execute.
        markup: `<div class="page">${body.replace(/<script[\s\S]*?<\/script>/gi, "")}</div>`,
    };
}

/** The edited texts as the field stores them: a JSON object of slot → text. */
export function parseOverrides(value: unknown): Record<string, string> {
    if (typeof value !== "string" || value.trim().length === 0) return {};
    try {
        const parsed: unknown = JSON.parse(value);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        return Object.fromEntries(
            Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
        );
    } catch {
        return {};
    }
}

/** The field value for a set of edited texts; empty when nothing was edited. */
export function serializeOverrides(overrides: Record<string, string>): string | null {
    return Object.keys(overrides).length > 0 ? JSON.stringify(overrides) : null;
}
