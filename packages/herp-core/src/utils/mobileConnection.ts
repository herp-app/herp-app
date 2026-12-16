import type { IMobileConnectionTarget, IParseMobileConnectionOptions } from "../IMobile.js";

/**
 * @file Parses the connection string the web shows as a QR code for the phone app, with its limits.
 */

/** The connection string version `parseMobileConnection` accepts. */
export const MOBILE_CONNECTION_VERSION = 1;

/** Largest connection string (in UTF-8 bytes) `parseMobileConnection` accepts. */
export const MOBILE_CONNECTION_MAX_BYTES = 2 * 1024;

/** The only path `local.url` may have: the mobile entry page assumes its API at `<origin>/api`. */
export const MOBILE_API_PATH = "/api";

/** Path of the mobile entry page the shell loads, relative to the API origin. */
export const MOBILE_PAGE_PATH = "/mobile.html";

/** Longest instance name, in code points, after control characters are stripped. */
export const MOBILE_CONNECTION_MAX_NAME_LENGTH = 80;

/** Longest SSID, in UTF-8 bytes (the 802.11 limit of 32 octets). */
export const MOBILE_CONNECTION_MAX_SSID_BYTES = 32;

/** One-time pairing token: 32 random bytes as unpadded base64url. */
const PAIRING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Control characters (C0, DEL, C1) and the bidi embedding/override/isolate controls, which
 * could make a displayed name read differently from what it is.
 */
const UNSAFE_TEXT_PATTERN = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;

/**
 * Characters a well-formed `local.url` never contains. The URL parser would silently accept
 * them (empty userinfo `@`, empty query `?` or hash `#`, `\` read as `/`), so they are refused
 * before parsing rather than normalised away.
 */
const URL_REFUSED_CHARACTERS = /[@?#\\\s\u0000-\u001f\u007f]/;

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
    return new TextEncoder().encode(value).length;
}

function stripUnsafe(value: string): string {
    return value.replace(UNSAFE_TEXT_PATTERN, "").trim();
}

function parseName(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const name = stripUnsafe(value);
    const length = [...name].length;
    return length >= 1 && length <= MOBILE_CONNECTION_MAX_NAME_LENGTH ? name : undefined;
}

/** Absent or empty is fine (`ok` without a value); anything else must be a string of at most 32 bytes. */
function parseSsid(value: unknown): { ok: true; value?: string } | { ok: false } {
    if (value === undefined) return { ok: true };
    if (typeof value !== "string") return { ok: false };
    const ssid = stripUnsafe(value);
    if (ssid === "") return { ok: true };
    return utf8Length(ssid) <= MOBILE_CONNECTION_MAX_SSID_BYTES ? { ok: true, value: ssid } : { ok: false };
}

/** The origin of an `https:` (or, with `allowHttp`, `http:`) URL whose path is exactly `/api`. */
function parseApiOrigin(value: unknown, allowHttp: boolean): string | undefined {
    if (typeof value !== "string" || URL_REFUSED_CHARACTERS.test(value)) return undefined;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return undefined;
    }
    const protocolAllowed = url.protocol === "https:" || (allowHttp && url.protocol === "http:");
    if (!protocolAllowed || url.hostname === "") return undefined;
    if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") return undefined;
    if (url.pathname !== MOBILE_API_PATH) return undefined;
    return url.origin;
}

/**
 * Parse the connection string a phone scans from the pairing QR code (`IMobileConnection` as
 * JSON). Requires a JSON string of at most 2 KB with `v === 1`, a `name` of 1–80 characters
 * (control characters stripped), a 43-character base64url `token`, and a `local.url` that is
 * `https:` (or `http:` with `allowHttp`) without userinfo, query or hash and with the path
 * exactly `/api`. `local.ssid` is optional, at most 32 bytes. `cloud` and unknown fields are
 * dropped. Anything malformed yields `undefined`.
 *
 * The addresses are rebuilt from the parsed origin: `apiBase = <origin>/api`,
 * `pageUrl = <origin>/mobile.html`.
 */
export function parseMobileConnection(raw: unknown, options: IParseMobileConnectionOptions = {}): IMobileConnectionTarget | undefined {
    if (typeof raw !== "string") return undefined;
    // UTF-8 never takes fewer bytes than UTF-16 code units, so the length check is a cheap pre-filter.
    if (raw.length > MOBILE_CONNECTION_MAX_BYTES || utf8Length(raw) > MOBILE_CONNECTION_MAX_BYTES) return undefined;

    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return undefined;
    }
    if (!isRecord(value) || value.v !== MOBILE_CONNECTION_VERSION || !isRecord(value.local)) return undefined;

    const name = parseName(value.name);
    const token = typeof value.token === "string" && PAIRING_TOKEN_PATTERN.test(value.token) ? value.token : undefined;
    const origin = parseApiOrigin(value.local.url, options.allowHttp === true);
    const ssid = parseSsid(value.local.ssid);
    if (name === undefined || token === undefined || origin === undefined || !ssid.ok) return undefined;

    return {
        v: 1,
        name,
        ...(ssid.value !== undefined ? { ssid: ssid.value } : {}),
        token,
        apiBase: origin + MOBILE_API_PATH,
        origin,
        pageUrl: origin + MOBILE_PAGE_PATH,
    };
}
