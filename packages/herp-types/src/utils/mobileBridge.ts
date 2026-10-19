import { isHid } from "../Hid.js";
import type {
    MobilePageErrorCode,
    MobilePageMessage,
    MobileScreen,
    MobileScreenKind,
    MobileShellMessage,
    MobileTokenUnavailableReason,
} from "../IMobileBridge.js";

/** The bridge protocol version both parsers accept. */
export const MOBILE_BRIDGE_VERSION = 1;

/** Largest JSON string (in UTF-8 bytes) the parsers accept. */
export const MOBILE_BRIDGE_MAX_MESSAGE_BYTES = 64 * 1024;

/** URL schemes `openExternal` may hand to the shell. */
export const MOBILE_OPEN_EXTERNAL_PROTOCOLS: ReadonlyArray<string> = ["http:", "https:", "tel:", "mailto:"];

/** Screen kinds known to this version of the contract. */
export const MOBILE_SCREEN_KINDS: ReadonlyArray<MobileScreenKind> = ["task", "display"];

/** Upper bound for opaque string ids (session nonce, request id). */
const MAX_ID_LENGTH = 256;

const TOKEN_UNAVAILABLE_REASONS: ReadonlyArray<MobileTokenUnavailableReason> = ["offline", "sessionEnded"];
const PAGE_ERROR_CODES: ReadonlyArray<MobilePageErrorCode> = ["bootFailed", "reloadRequired"];

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Object as is, or a JSON string of at most 64 KB parsed into an object, with `v === 1`. */
function toEnvelope(raw: unknown): Fields | undefined {
    let value: unknown = raw;
    if (typeof raw === "string") {
        // UTF-8 never takes fewer bytes than UTF-16 code units, so the length check is a cheap pre-filter.
        if (raw.length > MOBILE_BRIDGE_MAX_MESSAGE_BYTES || new TextEncoder().encode(raw).length > MOBILE_BRIDGE_MAX_MESSAGE_BYTES) {
            return undefined;
        }
        try {
            value = JSON.parse(raw);
        } catch {
            return undefined;
        }
    }
    if (!isRecord(value) || value.v !== MOBILE_BRIDGE_VERSION || typeof value.type !== "string") return undefined;
    return value;
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.length > 0;
}

/** Opaque id such as the session nonce or a request id: non-empty and bounded. */
function isOpaqueId(value: unknown): value is string {
    return isNonEmptyString(value) && value.length <= MAX_ID_LENGTH;
}

function isOneOf<T extends string>(value: unknown, allowed: ReadonlyArray<T>): value is T {
    return typeof value === "string" && (allowed as ReadonlyArray<string>).includes(value);
}

/** A positive, finite number of seconds. */
function isExpiresIn(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Optional field: absent is fine, present must pass `check`. */
function optional<T>(value: unknown, check: (v: unknown) => v is T): { ok: true; value: T | undefined } | { ok: false } {
    if (value === undefined) return { ok: true, value: undefined };
    return check(value) ? { ok: true, value } : { ok: false };
}

function isString(value: unknown): value is string {
    return typeof value === "string";
}

/** A string array; non-string entries make the whole list invalid. */
function parseStringList(value: unknown): string[] | undefined {
    if (!Array.isArray(value) || !value.every(isString)) return undefined;
    return [...value];
}

/** Screen kinds advertised by the page; kinds unknown to this contract version are dropped. */
function parseScreenKinds(value: unknown): MobileScreenKind[] | undefined {
    const list = parseStringList(value);
    if (!list) return undefined;
    return list.filter((kind): kind is MobileScreenKind => isOneOf(kind, MOBILE_SCREEN_KINDS));
}

function parseScreen(value: unknown): MobileScreen | undefined {
    if (!isRecord(value)) return undefined;
    if (value.kind === "task") {
        return isHid(value.taskHid) ? { kind: "task", taskHid: value.taskHid } : undefined;
    }
    if (value.kind === "display") {
        if (!isHid(value.contentHid)) return undefined;
        const displayHid = optional(value.displayHid, isHid);
        if (!displayHid.ok) return undefined;
        return displayHid.value !== undefined
            ? { kind: "display", contentHid: value.contentHid, displayHid: displayHid.value }
            : { kind: "display", contentHid: value.contentHid };
    }
    return undefined;
}

/** `http`, `https`, `tel` or `mailto` URL; anything that does not parse is refused. */
function isExternalUrl(value: unknown): value is string {
    if (!isNonEmptyString(value)) return false;
    try {
        return MOBILE_OPEN_EXTERNAL_PROTOCOLS.includes(new URL(value).protocol);
    } catch {
        return false;
    }
}

/**
 * Parse a shell → page message. Accepts an object or a JSON string of at most 64 KB, requires
 * `v === 1`, validates every field and returns a fresh object without unknown fields. Anything
 * malformed, and any unknown `type`, yields `undefined`.
 */
export function parseMobileShellMessage(raw: unknown): MobileShellMessage | undefined {
    const msg = toEnvelope(raw);
    if (!msg || !isOpaqueId(msg.session)) return undefined;
    const session = msg.session;

    switch (msg.type) {
        case "init": {
            const screen = parseScreen(msg.screen);
            const features = parseStringList(msg.features);
            const tenant = optional(msg.tenant, isNonEmptyString);
            if (!isNonEmptyString(msg.token) || !isExpiresIn(msg.expiresIn) || !screen || !features || !tenant.ok) return undefined;
            return {
                v: 1,
                type: "init",
                session,
                token: msg.token,
                expiresIn: msg.expiresIn,
                ...(tenant.value !== undefined ? { tenant: tenant.value } : {}),
                screen,
                features,
            };
        }
        case "token":
            if (!isOpaqueId(msg.requestId) || !isNonEmptyString(msg.token) || !isExpiresIn(msg.expiresIn)) return undefined;
            return { v: 1, type: "token", session, requestId: msg.requestId, token: msg.token, expiresIn: msg.expiresIn };
        case "tokenUnavailable":
            if (!isOpaqueId(msg.requestId) || !isOneOf(msg.reason, TOKEN_UNAVAILABLE_REASONS)) return undefined;
            return { v: 1, type: "tokenUnavailable", session, requestId: msg.requestId, reason: msg.reason };
        case "resume":
        case "back":
            return { v: 1, type: msg.type, session };
        default:
            return undefined;
    }
}

/**
 * Parse a page → shell message. Same rules as `parseMobileShellMessage`; additionally
 * `openExternal.url` must be an `http`, `https`, `tel` or `mailto` URL, and `ready.screens`
 * keeps only screen kinds this contract version knows.
 */
export function parseMobilePageMessage(raw: unknown): MobilePageMessage | undefined {
    const msg = toEnvelope(raw);
    if (!msg) return undefined;

    if (msg.type === "ready") {
        const screens = parseScreenKinds(msg.screens);
        const features = parseStringList(msg.features);
        if (!screens || !features) return undefined;
        return { v: 1, type: "ready", screens, features };
    }

    if (msg.type === "error") {
        const session = optional(msg.session, isOpaqueId);
        const message = optional(msg.message, isString);
        if (!session.ok || !message.ok || !isOneOf(msg.code, PAGE_ERROR_CODES)) return undefined;
        return {
            v: 1,
            type: "error",
            ...(session.value !== undefined ? { session: session.value } : {}),
            code: msg.code,
            ...(message.value !== undefined ? { message: message.value } : {}),
        };
    }

    if (!isOpaqueId(msg.session)) return undefined;
    const session = msg.session;

    switch (msg.type) {
        case "loaded": {
            const title = optional(msg.title, isString);
            if (!title.ok) return undefined;
            return title.value !== undefined ? { v: 1, type: "loaded", session, title: title.value } : { v: 1, type: "loaded", session };
        }
        case "requestToken":
            if (!isOpaqueId(msg.requestId)) return undefined;
            return { v: 1, type: "requestToken", session, requestId: msg.requestId };
        case "submitted":
            if (!isHid(msg.taskHid) || !isNonEmptyString(msg.button)) return undefined;
            return { v: 1, type: "submitted", session, taskHid: msg.taskHid, button: msg.button };
        case "navigate": {
            const screen = parseScreen(msg.screen);
            if (!screen) return undefined;
            return { v: 1, type: "navigate", session, screen };
        }
        case "openExternal":
            if (!isExternalUrl(msg.url)) return undefined;
            return { v: 1, type: "openExternal", session, url: msg.url };
        case "close":
            return { v: 1, type: "close", session };
        default:
            return undefined;
    }
}
