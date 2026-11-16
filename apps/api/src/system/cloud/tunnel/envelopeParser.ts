import { CLOUD_METHODS, CLOUD_REQUEST_HEADERS, CLOUD_TUNNEL_LIMITS, cloudRequestTarget } from 'herp-types/cloud';
import type { CloudMethod, ICloudRequest } from 'herp-types/cloud';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file The envelope parser: what arrives on the tunnel's `request` event, checked before
 * anything of it reaches the REST stack. The raw value is `unknown` and narrowed field by field.
 *
 * The validators (`utf8ByteLength`, `isWhatwgTarget`, the header-value grammar) read the envelope
 * as `herp-types/cloud` describes it (`ICloudRequest`, `CLOUD_TUNNEL_LIMITS`), and the relay must
 * read it the same, to the byte: a target the relay passes and the core refuses fails one request,
 * but a header the core answers that the relay refuses closes the tunnel. Whether the two agree is
 * proven where both run together, until the validators move into herp-types.
 */

/** A UTF-16 low surrogate, the second half of a pair. */
function isLowSurrogate(unit: number): boolean {
    return unit >= 0xdc00 && unit <= 0xdfff;
}

/**
 * Bytes of `text` in UTF-8, computed without encoding it. A lone surrogate counts three bytes, as the
 * U+FFFD that `TextEncoder` writes in its place.
 */
export function utf8ByteLength(text: string): number {
    let bytes = 0;
    for (let index = 0; index < text.length; index++) {
        const unit = text.charCodeAt(index);
        if (unit < 0x80) {
            bytes += 1;
        } else if (unit < 0x800) {
            bytes += 2;
        } else if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < text.length && isLowSurrogate(text.charCodeAt(index + 1))) {
            bytes += 4;
            index++;
        } else {
            bytes += 3;
        }
    }
    return bytes;
}

/** Only the parser's own base; it never appears in an envelope. */
const TARGET_BASE = 'http://t.invalid';

/**
 * Whether `path` and `query` are in WHATWG form: what `new URL(target, base)` gives back unchanged.
 * The core injects the target, and `inject` normalizes a URL, so a target the parser would change
 * (dot segments, a backslash, a raw quote, a fragment, a protocol-relative `//`) would no longer match
 * an outside signature, and would reach another route than the allowlist judged.
 */
export function isWhatwgTarget(path: string, query: string | undefined): boolean {
    if (!path.startsWith('/') || path.startsWith('//')) {
        return false;
    }
    const target = cloudRequestTarget({ path, query });
    let url: URL;
    try {
        url = new URL(target, TARGET_BASE);
    } catch {
        return false;
    }
    return url.origin === TARGET_BASE && url.hash === '' && `${url.pathname}${url.search}` === target;
}

export function isAllowedHeader<T extends string>(name: string, allowlist: ReadonlyArray<T>): name is T {
    return (allowlist as ReadonlyArray<string>).includes(name);
}

/**
 * Header values follow Node's own grammar: tab, visible ASCII and Latin-1. No header can be split or
 * smuggled, and nothing the relay would refuse in an answer leaves the core.
 */
export const CLOUD_HEADER_VALUE = /^[\t\x20-\x7E\x80-\xFF]*$/;

/** The relay's correlation id: a UUID today; any short run of visible ASCII is kept as it is. */
const ENVELOPE_ID = /^[\x21-\x7E]{1,64}$/;

/** The central service an envelope comes from, as the relay names it from the service token. */
const VIA = /^[\x21-\x7E]{1,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isCloudMethod(value: unknown): value is CloudMethod {
    return typeof value === 'string' && (CLOUD_METHODS as ReadonlyArray<string>).includes(value);
}

/** Whether `value` names a central service the way the relay does. */
export function isCloudVia(value: unknown): value is string {
    return typeof value === 'string' && VIA.test(value);
}

/**
 * Checks an envelope's or a transfer's target: strings within `maxTargetBytes`, in WHATWG form.
 */
export function readCloudTarget(path: unknown, query: unknown): { path: string; query?: string } | CloudTunnelError {
    if (typeof path !== 'string' || (query !== undefined && typeof query !== 'string')) {
        return new CloudTunnelError('envelope-invalid', 'path and query must be strings.');
    }
    // Narrowed by hand: apps/api compiles without strictNullChecks, which leaves `query` unknown here.
    const queryText = query as string | undefined;
    if (path.length + (queryText?.length ?? 0) > CLOUD_TUNNEL_LIMITS.maxTargetBytes
        || utf8ByteLength(path) + utf8ByteLength(queryText ?? '') > CLOUD_TUNNEL_LIMITS.maxTargetBytes) {
        return new CloudTunnelError('envelope-invalid', `The target exceeds ${CLOUD_TUNNEL_LIMITS.maxTargetBytes} bytes.`);
    }
    if (!isWhatwgTarget(path, queryText)) {
        return new CloudTunnelError('envelope-invalid', 'The target is not in WHATWG form.');
    }
    return { path, ...(queryText !== undefined ? { query: queryText } : {}) };
}

/**
 * Keeps the headers of `allowlist` and drops the others (a newer relay may know more). A value that
 * breaks the header grammar, or headers above `maxHeaderBytes`, are `envelope-invalid`.
 */
export function readCloudHeaders<T extends string>(headers: unknown, allowlist: ReadonlyArray<T>): Partial<Record<T, string>> | CloudTunnelError {
    if (!isRecord(headers)) {
        return new CloudTunnelError('envelope-invalid', 'headers must be an object.');
    }
    const kept: Partial<Record<T, string>> = {};
    let headerBytes = 0;
    for (const [name, value] of Object.entries(headers)) {
        if (!isAllowedHeader(name, allowlist)) {
            continue;
        }
        if (typeof value !== 'string' || !CLOUD_HEADER_VALUE.test(value)) {
            return new CloudTunnelError('envelope-invalid', 'A header value is not a string of tab, visible ASCII and Latin-1 characters.');
        }
        headerBytes += utf8ByteLength(name) + utf8ByteLength(value);
        kept[name] = value;
    }
    if (headerBytes > CLOUD_TUNNEL_LIMITS.maxHeaderBytes) {
        return new CloudTunnelError('envelope-invalid', `The headers exceed ${CLOUD_TUNNEL_LIMITS.maxHeaderBytes} bytes.`);
    }
    return kept;
}

/** The envelope's id if it carries a usable one, else `''`: even a refusal echoes what it can. */
export function cloudEnvelopeIdOf(raw: unknown): string {
    return isRecord(raw) && typeof raw.id === 'string' && ENVELOPE_ID.test(raw.id) ? raw.id : '';
}

/**
 * Checks an envelope from the tunnel's `request` event and returns it with only what the core uses:
 * the allowlisted request headers (others are dropped, as the relay drops them; a newer relay may
 * know more), the body as a `Buffer` over the same bytes, and nothing it does not know. A malformed
 * envelope is refused with `envelope-invalid`, a body above the limit with `payload-too-large`.
 *
 * The `authorization` header is checked like every other here and judged by the Bearer bridge, which
 * refuses a missing or foreign scheme with `bearer-invalid`.
 */
export function parseCloudRequest(raw: unknown): ICloudRequest | CloudTunnelError {
    if (!isRecord(raw)) {
        return new CloudTunnelError('envelope-invalid', 'The envelope is not an object.');
    }
    const { id, method, path, query, headers, body, via } = raw;
    if (typeof id !== 'string' || !ENVELOPE_ID.test(id)) {
        return new CloudTunnelError('envelope-invalid', 'The envelope id is not 1 to 64 visible ASCII characters.');
    }
    if (!isCloudMethod(method)) {
        return new CloudTunnelError('envelope-invalid', `The method is not one of ${CLOUD_METHODS.join(', ')}.`);
    }
    const target = readCloudTarget(path, query);
    if (target instanceof CloudTunnelError) {
        return target;
    }
    const queryText = target.query;
    const kept = readCloudHeaders(headers, CLOUD_REQUEST_HEADERS);
    if (kept instanceof CloudTunnelError) {
        return kept;
    }
    if (body !== undefined && !(body instanceof Uint8Array)) {
        return new CloudTunnelError('envelope-invalid', 'The body is not bytes.');
    }
    const bytes = body as Uint8Array | undefined;
    if (bytes !== undefined && bytes.byteLength > CLOUD_TUNNEL_LIMITS.maxBodyBytes) {
        return new CloudTunnelError('payload-too-large', `The body exceeds ${CLOUD_TUNNEL_LIMITS.maxBodyBytes} bytes.`);
    }
    if (via !== undefined && !isCloudVia(via)) {
        return new CloudTunnelError('envelope-invalid', 'via is not 1 to 128 visible ASCII characters.');
    }
    const viaText = via as string | undefined;
    return {
        id,
        method,
        path: target.path,
        ...(queryText !== undefined ? { query: queryText } : {}),
        headers: kept,
        // A Buffer over the same memory: socket.io hands Node a Buffer already, and a body is never copied.
        ...(bytes !== undefined && bytes.byteLength > 0 ? { body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) } : {}),
        ...(viaText !== undefined ? { via: viaText } : {}),
    };
}
