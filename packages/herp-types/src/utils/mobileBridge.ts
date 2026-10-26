import { isHid } from "../hid/index.js";
import type {
    MobilePageErrorCode,
    MobilePageMessage,
    MobileScreen,
    MobileScreenKind,
    MobileShellMessage,
    MobileTaskButton,
    MobileTaskButtonColor,
    MobileTokenUnavailableReason,
} from "../IMobileBridge.js";

/**
 * @file Parsers of the phone bridge (contract in `IMobileBridge`): every message crossing the
 * WebView bridge, in either direction, is read through `parseMobileShellMessage` /
 * `parseMobilePageMessage`, which validate each field and drop unknown ones; `toMobileTaskButton`
 * shapes a configured task button into a `taskButtons` entry the parser accepts. Dependency-free
 * besides the hid module, so `herp-types/mobile` can re-export it.
 */

/** The bridge protocol version both parsers accept. */
export const MOBILE_BRIDGE_VERSION = 1;

/** Largest JSON string (in UTF-8 bytes) the parsers accept. */
export const MOBILE_BRIDGE_MAX_MESSAGE_BYTES = 64 * 1024;

/** URL schemes `openExternal` may hand to the shell. */
export const MOBILE_OPEN_EXTERNAL_PROTOCOLS: ReadonlyArray<string> = ["http:", "https:", "tel:", "mailto:"];

/** Screen kinds known to this version of the contract. */
export const MOBILE_SCREEN_KINDS: ReadonlyArray<MobileScreenKind> = ["task", "display"];

/** Most buttons one `taskButtons` message may carry. */
export const MOBILE_TASK_BUTTONS_MAX = 8;

/** Longest task button key (UTF-16 code units). */
export const MOBILE_TASK_BUTTON_MAX_KEY_LENGTH = 128;

/** Longest task button label (UTF-16 code units). */
export const MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH = 80;

/** Largest `viewport.bottomInset` in CSS pixels. */
export const MOBILE_VIEWPORT_MAX_BOTTOM_INSET = 4096;

/** Colours a task button may carry. */
export const MOBILE_TASK_BUTTON_COLORS: ReadonlyArray<MobileTaskButtonColor> = ["primary", "secondary", "error", "warning", "success", "info"];

/** Material icon name: lower-case letters, digits and underscores. */
const ICON_PATTERN = /^[a-z0-9_]{1,64}$/;

/** C0 / C1 control characters (line breaks, tabs, NUL, ...). */
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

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

/** Task button key: non-empty, bounded, no control characters. */
function isTaskButtonKey(value: unknown): value is string {
    return isNonEmptyString(value) && value.length <= MOBILE_TASK_BUTTON_MAX_KEY_LENGTH && !CONTROL_CHARS.test(value);
}

/** Task button label: non-blank, bounded, a single line without control characters. */
function isTaskButtonLabel(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0 && value.length <= MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH && !CONTROL_CHARS.test(value);
}

function isTaskButtonIcon(value: unknown): value is string {
    return typeof value === "string" && ICON_PATTERN.test(value);
}

function isTrue(value: unknown): value is true {
    return value === true;
}

function parseTaskButton(value: unknown): MobileTaskButton | undefined {
    if (!isRecord(value) || !isTaskButtonKey(value.key) || !isTaskButtonLabel(value.label)) return undefined;
    const color = optional(value.color, (c): c is MobileTaskButtonColor => isOneOf(c, MOBILE_TASK_BUTTON_COLORS));
    const icon = optional(value.icon, isTaskButtonIcon);
    // `primary: false` is the same as absent and normalised away.
    const primary = value.primary === false ? { ok: true as const, value: undefined } : optional(value.primary, isTrue);
    if (!color.ok || !icon.ok || !primary.ok) return undefined;
    return {
        key: value.key,
        label: value.label,
        ...(color.value !== undefined ? { color: color.value } : {}),
        ...(icon.value !== undefined ? { icon: icon.value } : {}),
        ...(primary.value ? { primary: true as const } : {}),
    };
}

/** At most `MOBILE_TASK_BUTTONS_MAX` valid buttons with distinct keys; one bad entry refuses the list. */
function parseTaskButtons(value: unknown): MobileTaskButton[] | undefined {
    if (!Array.isArray(value) || value.length > MOBILE_TASK_BUTTONS_MAX) return undefined;
    const buttons: MobileTaskButton[] = [];
    for (const entry of value) {
        const button = parseTaskButton(entry);
        if (!button || buttons.some((existing) => existing.key === button.key)) return undefined;
        buttons.push(button);
    }
    return buttons;
}

/** A finite inset between 0 and `MOBILE_VIEWPORT_MAX_BOTTOM_INSET` CSS pixels. */
function isBottomInset(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MOBILE_VIEWPORT_MAX_BOTTOM_INSET;
}

/** A configured task button as the page resolved it (label already translated / defaulted). */
export interface MobileTaskButtonInput {
    key: string;
    label: string;
    color?: string;
    icon?: string;
    primary?: boolean;
}

/**
 * Shape a configured task button into a `taskButtons` entry `parseMobilePageMessage` accepts:
 * whitespace and control characters in the label collapse to single spaces and an over-long label
 * is cut with an ellipsis; an unknown colour or an icon that is no Material icon name is left out.
 * `undefined` when the key is unusable (empty, too long, control characters) or the label blank.
 */
export function toMobileTaskButton(input: MobileTaskButtonInput): MobileTaskButton | undefined {
    if (!isTaskButtonKey(input.key)) return undefined;
    let label = input.label.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
    if (label.length === 0) return undefined;
    if (label.length > MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH) {
        // Never cut a surrogate pair in half.
        const cut = /[\ud800-\udbff]/.test(label.charAt(MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH - 2)) ? MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH - 2 : MOBILE_TASK_BUTTON_MAX_LABEL_LENGTH - 1;
        label = `${label.slice(0, cut).trimEnd()}\u2026`;
    }
    return {
        key: input.key,
        label,
        ...(isOneOf(input.color, MOBILE_TASK_BUTTON_COLORS) ? { color: input.color } : {}),
        ...(isTaskButtonIcon(input.icon) ? { icon: input.icon } : {}),
        ...(input.primary === true ? { primary: true as const } : {}),
    };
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
 * malformed, and any unknown `type`, yields `undefined`. `pressButton.key` follows the task button
 * key rules; `viewport.bottomInset` is a finite number of CSS pixels from 0 to 4096.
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
        case "pressButton":
            if (!isTaskButtonKey(msg.key)) return undefined;
            return { v: 1, type: "pressButton", session, key: msg.key };
        case "viewport":
            if (!isBottomInset(msg.bottomInset)) return undefined;
            return { v: 1, type: "viewport", session, bottomInset: msg.bottomInset };
        default:
            return undefined;
    }
}

/**
 * Parse a page → shell message. Same rules as `parseMobileShellMessage`; additionally
 * `openExternal.url` must be an `http`, `https`, `tel` or `mailto` URL, and `ready.screens`
 * keeps only screen kinds this contract version knows. `taskButtons` needs a boolean `busy` and at
 * most 8 buttons with distinct keys (non-empty, at most 128 characters, no control characters),
 * a non-blank single-line label of at most 80 characters, an optional palette colour, an optional
 * Material icon name (`[a-z0-9_]{1,64}`) and an optional `primary: true`; one invalid button
 * refuses the whole message.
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
        case "jobFired":
            if (!isOpaqueId(msg.jobId)) return undefined;
            return { v: 1, type: "jobFired", session, jobId: msg.jobId };
        case "taskButtons": {
            const buttons = parseTaskButtons(msg.buttons);
            if (!buttons || typeof msg.busy !== "boolean") return undefined;
            return { v: 1, type: "taskButtons", session, buttons, busy: msg.busy };
        }
        default:
            return undefined;
    }
}
