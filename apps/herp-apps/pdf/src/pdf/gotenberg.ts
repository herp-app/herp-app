/**
 * The render backend: Gotenberg (MIT) in its own container, pinned to a
 * version. Chromium lives there, not in this app — the app image stays small,
 * the browser is replaceable, and a Chrome that changes its pagination
 * behavior changes it on an upgrade we chose, not on an image rebuild.
 *
 * Only the html route is used (`/forms/chromium/convert/html`): the document
 * html is complete and self-contained, images are already inlined as data
 * URIs, so the browser needs no network and no herp session. That also keeps
 * the renderer offline — nothing in the page can phone home.
 */

/** The render backend as the document service sees it — one call, html in,
 *  pdf out. The seam keeps the pipeline testable without a container and
 *  leaves room for a second backend (pdfmake for label sheets) later. */
export interface IPdfRenderer {
    render(html: string): Promise<Buffer>;
}

export interface IGotenbergOptions {
    /** Base url of the Gotenberg container, e.g. http://gotenberg:3000. */
    url: string;
    /** Hard cap per document. */
    timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export class GotenbergError extends Error {}

/**
 * Renders one html document to pdf bytes.
 *
 * Page size and margins travel INSIDE the html (`@page`), not as form fields:
 * one place decides the layout, and the template stays the whole truth about
 * how a document looks.
 */
export async function htmlToPdf(html: string, options: IGotenbergOptions): Promise<Buffer> {
    const form = new FormData();
    // Gotenberg requires the main file to be named index.html.
    form.append("files", new Blob([html], { type: "text/html" }), "index.html");
    // Chromium's own print backgrounds: without it every colored block and
    // every rule in the document prints white.
    form.append("printBackground", "true");
    // The template decides the boxes; Chromium must not add its own.
    form.append("preferCssPageSize", "true");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
        const response = await fetch(`${options.url.replace(/\/$/, "")}/forms/chromium/convert/html`, {
            method: "POST",
            body: form,
            signal: controller.signal,
        });
        if (!response.ok) {
            const detail = await response.text().catch(() => "");
            throw new GotenbergError(`Gotenberg answered HTTP ${response.status}`
                + (detail ? `: ${detail.slice(0, 300)}` : ""));
        }
        return Buffer.from(await response.arrayBuffer());
    } catch (e) {
        if (e instanceof GotenbergError) throw e;
        if (e instanceof Error && e.name === "AbortError") {
            throw new GotenbergError(`Gotenberg did not answer within `
                + `${options.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`);
        }
        throw new GotenbergError(`Gotenberg at ${options.url} is not reachable: `
            + (e instanceof Error ? e.message : String(e)));
    } finally {
        clearTimeout(timeout);
    }
}

/** The Gotenberg-backed renderer. */
export function gotenbergRenderer(options: IGotenbergOptions): IPdfRenderer {
    return { render: (html) => htmlToPdf(html, options) };
}
