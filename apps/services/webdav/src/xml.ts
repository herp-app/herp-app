import type { IWebdavEntry } from "./types.js";

/** Escape a string for use in XML text content / attribute values. */
export function xmlEscape(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** Encode a path for an href: per-segment URI encoding, slashes kept. */
export function encodeHref(path: string): string {
    return path
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
}

/** RFC 1123 date for getlastmodified ("Tue, 07 Jul 2026 10:00:00 GMT"). */
function httpDate(iso: string | undefined): string | undefined {
    if (!iso) return undefined;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? undefined : date.toUTCString();
}

/** ISO 8601 date for creationdate. */
function isoDate(iso: string | undefined): string | undefined {
    if (!iso) return undefined;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

const SUPPORTED_LOCK =
    "<D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock>";

/** The prop block of one entry (shared by PROPFIND and LOCK discovery). */
function propXml(entry: IWebdavEntry, lockDiscovery?: string): string {
    const props: Array<string> = [];
    props.push(`<D:displayname>${xmlEscape(entry.name)}</D:displayname>`);
    props.push(entry.collection ? "<D:resourcetype><D:collection/></D:resourcetype>" : "<D:resourcetype/>");

    if (!entry.collection) {
        if (entry.size !== undefined) props.push(`<D:getcontentlength>${entry.size}</D:getcontentlength>`);
        props.push(`<D:getcontenttype>${xmlEscape(entry.mimeType || "application/octet-stream")}</D:getcontenttype>`);
        if (entry.etag) props.push(`<D:getetag>"${xmlEscape(entry.etag)}"</D:getetag>`);
    }

    const modified = httpDate(entry.mtime);
    if (modified) props.push(`<D:getlastmodified>${modified}</D:getlastmodified>`);
    const created = isoDate(entry.ctime);
    if (created) props.push(`<D:creationdate>${created}</D:creationdate>`);

    props.push(SUPPORTED_LOCK);
    props.push(lockDiscovery ?? "<D:lockdiscovery/>");

    return props.join("");
}

/** One <D:response> of a 207 multistatus. `href` must be pre-encoded. */
export function responseXml(href: string, entry: IWebdavEntry, lockDiscovery?: string): string {
    return (
        "<D:response>" +
        `<D:href>${xmlEscape(href)}</D:href>` +
        "<D:propstat>" +
        `<D:prop>${propXml(entry, lockDiscovery)}</D:prop>` +
        "<D:status>HTTP/1.1 200 OK</D:status>" +
        "</D:propstat>" +
        "</D:response>"
    );
}

export function multistatusXml(responses: Array<string>): string {
    return (
        '<?xml version="1.0" encoding="utf-8"?>' +
        '<D:multistatus xmlns:D="DAV:">' +
        responses.join("") +
        "</D:multistatus>"
    );
}

/** PROPPATCH answer: every requested property is refused (herp metadata is
 *  maintained in the web UI, not via WebDAV dead properties). */
export function proppatchForbiddenXml(href: string, propertyNames: Array<string>): string {
    const props = propertyNames.length > 0
        ? propertyNames.map((name) => `<${xmlEscape(name)}/>`).join("")
        : "<D:prop/>";
    return multistatusXml([
        "<D:response>" +
        `<D:href>${xmlEscape(href)}</D:href>` +
        "<D:propstat>" +
        `<D:prop>${props}</D:prop>` +
        "<D:status>HTTP/1.1 403 Forbidden</D:status>" +
        "</D:propstat>" +
        "</D:response>",
    ]);
}

/** lockdiscovery body of an active exclusive write lock. */
export function lockDiscoveryXml(token: string, owner: string | undefined, timeoutSeconds: number, href: string): string {
    return (
        "<D:lockdiscovery><D:activelock>" +
        "<D:locktype><D:write/></D:locktype>" +
        "<D:lockscope><D:exclusive/></D:lockscope>" +
        "<D:depth>0</D:depth>" +
        (owner ? `<D:owner>${owner}</D:owner>` : "") +
        `<D:timeout>Second-${timeoutSeconds}</D:timeout>` +
        `<D:locktoken><D:href>${xmlEscape(token)}</D:href></D:locktoken>` +
        `<D:lockroot><D:href>${xmlEscape(href)}</D:href></D:lockroot>` +
        "</D:activelock></D:lockdiscovery>"
    );
}

/** Full LOCK response body. */
export function lockResponseXml(token: string, owner: string | undefined, timeoutSeconds: number, href: string): string {
    return (
        '<?xml version="1.0" encoding="utf-8"?>' +
        '<D:prop xmlns:D="DAV:">' +
        lockDiscoveryXml(token, owner, timeoutSeconds, href) +
        "</D:prop>"
    );
}

/** Names of the properties requested in a PROPPATCH body (best effort). */
export function extractPropertyNames(body: string): Array<string> {
    const names = new Set<string>();
    const propBlocks = body.match(/<(?:[A-Za-z0-9_-]+:)?prop[\s>][\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?prop>/g) ?? [];
    for (const block of propBlocks) {
        const inner = block.replace(/^<[^>]*>/, "").replace(/<\/[^>]*>$/, "");
        for (const tag of inner.match(/<([A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?)[\s/>]/g) ?? []) {
            const name = /^<([A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?)/.exec(tag)?.[1];
            if (name) names.add(name);
        }
    }
    return [...names];
}

/** The <D:owner> content of a LOCK request body (best effort). */
export function extractLockOwner(body: string): string | undefined {
    const match = /<(?:[A-Za-z0-9_-]+:)?owner[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?owner>/.exec(body);
    return match ? match[1].trim() : undefined;
}
