import type { FastifyReply } from "fastify";

/**
 * @file Safety headers for routes that hand out stored file bytes under herp's origin (asset blobs,
 * previews, workflow task files). The stored media type is the uploader's — or a mail sender's —
 * claim: it is served only as one well-formed type (a list such as "text/plain, text/html", which
 * a browser reads as its last entry, becomes a plain download), never sniffed into another, and
 * every file but a PDF is sandboxed, so nothing a file contains runs as herp when it is opened.
 */

/**
 * The sandbox every served file but a PDF gets: no scripts, forms or popups, an origin of its own,
 * and nothing loaded from elsewhere (a received html file must not call home). Inline styles and
 * data: pictures keep a document readable; a picture, video or text opened on its own is not
 * affected.
 */
export const FILE_SANDBOX_POLICY = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";

/** One `type/subtype` (RFC 9110 tokens) — no list, no comment, nothing a browser could read otherwise. */
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const CHARSET = /^[a-z0-9][a-z0-9._:-]*$/;

/**
 * The media type a stored file is served as: its type lower-cased, with a well-formed charset
 * kept; anything that is not exactly one media type is served as `application/octet-stream`.
 */
export function servedFileType(mimeType: string | undefined): string {
    const [essence, ...parameters] = (mimeType ?? "").split(";");
    const type = essence.trim().toLowerCase();
    if (!MEDIA_TYPE.test(type)) { return "application/octet-stream"; }
    for (const parameter of parameters) {
        const [name, value] = parameter.split("=").map((part) => part.trim().toLowerCase().replace(/^"(.*)"$/, "$1"));
        if (name === "charset" && value !== undefined && CHARSET.test(value)) { return `${type}; charset=${value}`; }
    }
    return type;
}

/**
 * Sets the type and safety headers on a reply that streams a stored file — before a conditional
 * answer too, so a 304 brings the sandbox to a copy a browser kept. Returns the served type.
 */
export function setFileSafetyHeaders(reply: FastifyReply, mimeType: string | undefined): string {
    const type = servedFileType(mimeType);
    reply.header("content-type", type);
    reply.header("x-content-type-options", "nosniff");
    // The browsers' PDF viewers refuse to draw inside a sandbox; a PDF runs no page script.
    if (type !== "application/pdf") {
        reply.header("content-security-policy", FILE_SANDBOX_POLICY);
    }
    return type;
}
