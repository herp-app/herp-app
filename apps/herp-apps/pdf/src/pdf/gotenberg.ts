/**
 * @file The render backend: Gotenberg (MIT) in its own container, pinned to a
 * version. Chromium lives there, not in this app — the app image stays small,
 * the browser is replaceable, and a Chrome that changes its pagination
 * behavior changes it on an upgrade we chose, not on an image rebuild.
 *
 * Only the html route is used (`/forms/chromium/convert/html`): the document
 * html is complete and self-contained, images are already inlined as data
 * URIs, so the browser needs no network and no herp session. That also keeps
 * the renderer offline — nothing in the page can phone home.
 *
 * Usually Gotenberg is the sidecar the core runs next to the app. An own
 * Gotenberg can sit behind basic auth, then every call carries an
 * Authorization header. The password and the header never go into an error
 * or a log line.
 */

/** The render backend as the document service sees it — one call, html in,
 *  pdf out. The seam keeps the pipeline testable without a container and
 *  leaves room for a second backend (pdfmake for label sheets) later. */
export interface IPdfRenderer {
    render(html: string): Promise<Buffer>;
}

/** User and password of an own Gotenberg behind basic auth. */
export interface IGotenbergBasicAuth {
    user: string;
    password: string;
}

export interface IGotenbergOptions {
    /** Base url of the Gotenberg container, e.g. http://gotenberg:3000. */
    url: string;
    /** Hard cap per document. */
    timeoutMs?: number;
    /** Sent as an Authorization: Basic header when set. */
    basicAuth?: IGotenbergBasicAuth;
}

/** Where the renderer gets its options: fixed, or read again for every document. */
export type GotenbergOptionsSource = IGotenbergOptions | (() => IGotenbergOptions | Promise<IGotenbergOptions>);

export const DEFAULT_TIMEOUT_MS = 60_000;

export class GotenbergError extends Error {}

/** The url without user and password, for error texts and logs. A text that is no url stays as it is. */
export function redactUrl(url: string): string {
    try {
        const parsed = new URL(url);
        if (!parsed.username && !parsed.password) {
            return url;
        }
        parsed.username = "";
        parsed.password = "";
        return parsed.toString();
    } catch {
        return url;
    }
}

/**
 * The url to call and the basic auth to send. User and password written into the url become basic
 * auth: fetch refuses such a url, and its error would repeat the url with the password in it.
 * Basic auth from the settings wins over the url.
 */
function targetOf(options: IGotenbergOptions): { url: string; basicAuth?: IGotenbergBasicAuth } {
    const url = redactUrl(options.url);
    if (url === options.url || options.basicAuth) {
        return { url, ...(options.basicAuth ? { basicAuth: options.basicAuth } : {}) };
    }
    const parsed = new URL(options.url);
    return { url, basicAuth: { user: decodeURIComponent(parsed.username), password: decodeURIComponent(parsed.password) } };
}

/** The headers of a call: only the Authorization header, and only with basic auth. */
function headersOf(basicAuth: IGotenbergBasicAuth | undefined): Record<string, string> | undefined {
    if (!basicAuth) {
        return undefined;
    }
    return { Authorization: `Basic ${Buffer.from(`${basicAuth.user}:${basicAuth.password}`).toString("base64")}` };
}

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

    const target = targetOf(options);
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const headers = headersOf(target.basicAuth);
        const response = await fetch(`${target.url.replace(/\/$/, "")}/forms/chromium/convert/html`, {
            method: "POST",
            body: form,
            signal: controller.signal,
            ...(headers ? { headers } : {}),
        });
        if (!response.ok) {
            const detail = await response.text().catch(() => "");
            // A 401 is nearly always the basic auth settings, so the error says where to look.
            const hint = response.status === 401 ? " (check the basic auth settings of the app)" : "";
            throw new GotenbergError(`Gotenberg answered HTTP ${response.status}${hint}`
                + (detail ? `: ${detail.slice(0, 300)}` : ""));
        }
        return Buffer.from(await response.arrayBuffer());
    } catch (e) {
        if (e instanceof GotenbergError) throw e;
        if (e instanceof Error && e.name === "AbortError") {
            throw new GotenbergError(`Gotenberg did not answer within ${timeoutMs} ms`);
        }
        throw new GotenbergError(`Gotenberg at ${target.url} is not reachable: `
            + (e instanceof Error ? e.message : String(e)));
    } finally {
        clearTimeout(timeout);
    }
}

/**
 * The Gotenberg-backed renderer. With a function as source it asks for the options again for every
 * document, so a changed url, timeout or password works for the next document without a restart.
 */
export function gotenbergRenderer(options: GotenbergOptionsSource): IPdfRenderer {
    return {
        render: async (html) => htmlToPdf(html, typeof options === "function" ? await options() : options),
    };
}
