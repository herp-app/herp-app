import type { IMobileConnectionTarget, IPairResponse } from "herp-types/mobile";
import { MOBILE_API_PATH, TENANT_HEADER, parseMobileConnection } from "herp-types/mobile";
import { assetHidOf } from "../media/assetImage";
import { endpointsFromApiBase, isFromOtherInstallation, type IServerEndpoints, type ISessionStore, type IStoredSession } from "./sessionStore";

/**
 * @file The phone's connection to its herp server (plan §3): pairing, the in-memory access token with
 * single-flight refresh, authenticated requests (JSON, or a multipart upload such as a task photo)
 * and the end of the session; plus the verified address change and re-pairing with a new code
 * (follow-ups plan §6 "Settings").
 *
 * Pure module: `fetch`, the store, the clock and the timers are injected, so it runs in node tests.
 *
 * Error model — every failure a caller sees is one of:
 * - `SessionEndedError`: the server refused the refresh token (401) or there is no session. The
 *   store is already wiped and `onSessionEnded` listeners ran.
 * - `OfflineError`: network error, timeout, 5xx (including the refresh's 503 "session check
 *   unavailable"), 429 or any other answer that is no verdict on the session. The session is kept.
 * - `HttpError`: a non-2xx answer of an API call (from `apiJson`), 5xx included — a trigger's
 *   500 carries the message the card shows. `isTransientError` tells the offline-like ones apart.
 */

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface ITimers {
    setTimeout(callback: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}

export const defaultTimers: ITimers = {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export interface ISessionClientTimeouts {
    /** Every API request and the refresh. */
    requestMs: number;
    /** An API request with a multipart body (`IApiRequestInit.form`), e.g. a photo upload. */
    uploadMs: number;
    pairMs: number;
    logoutMs: number;
    /** One health probe. */
    healthMs: number;
    /** How long `pair` keeps probing before it gives up (the iOS local-network prompt may be open). */
    pairProbeDeadlineMs: number;
    /** Pause between two failed probes. */
    probeIntervalMs: number;
}

export const DEFAULT_TIMEOUTS: Readonly<ISessionClientTimeouts> = Object.freeze({
    requestMs: 10_000,
    uploadMs: 120_000,
    pairMs: 15_000,
    logoutMs: 5_000,
    healthMs: 10_000,
    pairProbeDeadlineMs: 10_000,
    probeIntervalMs: 1_000,
});

/** Minimum remaining lifetime `getAccessToken` guarantees by default. */
export const DEFAULT_MIN_TOKEN_VALIDITY_MS = 30_000;

/** Assumed lifetime of an access token whose `exp`/`iat` cannot be read. */
export const FALLBACK_TOKEN_LIFETIME_MS = 60_000;

export interface ISessionClientDeps {
    fetch: FetchFn;
    store: ISessionStore;
    /** Milliseconds, `Date.now` on the device. */
    now?: () => number;
    timers?: ITimers;
    /** Accept http API URLs. True in dev builds only. */
    allowHttp?: boolean;
    timeouts?: Partial<ISessionClientTimeouts>;
}

export class SessionEndedError extends Error {
    constructor(message = "Session ended") {
        super(message);
        this.name = "SessionEndedError";
    }
}

export class OfflineError extends Error {
    /** HTTP status when the server answered, e.g. 503; undefined for network errors and timeouts. */
    readonly status: number | undefined;
    constructor(message = "Server not reachable", status?: number) {
        super(message);
        this.name = "OfflineError";
        this.status = status;
    }
}

export class HttpError extends Error {
    readonly status: number;
    /** The server's `reason` field, when it sent one. */
    readonly reason: string | undefined;
    constructor(status: number, message: string, reason?: string) {
        super(message);
        this.name = "HttpError";
        this.status = status;
        this.reason = reason;
    }
}

export type SessionErrorKind = "sessionEnded" | "offline" | "http" | "unknown";

export function classifySessionError(error: unknown): SessionErrorKind {
    if (error instanceof SessionEndedError) return "sessionEnded";
    if (error instanceof OfflineError) return "offline";
    if (error instanceof HttpError) return "http";
    return "unknown";
}

/**
 * Whether a failed call says nothing about the request itself: offline, or a 5xx / 429 answer.
 * The home screen shows its offline state for these and keeps the session.
 */
export function isTransientError(error: unknown): boolean {
    if (error instanceof OfflineError) return true;
    return error instanceof HttpError && (error.status >= 500 || error.status === 429);
}

/** An access token and its remaining lifetime as this device measures it. */
export interface IAccessGrant {
    token: string;
    /** Remaining lifetime in seconds. */
    expiresIn: number;
    /** Local expiry, ms. */
    expiresAt: number;
}

/** The own user from `GET /users/info`, reduced to what the shell shows. */
export interface IMobileUserInfo {
    hid?: string;
    username?: string;
    realName?: string;
    email?: string;
    /** Asset hid of the profile picture. */
    avatar?: string;
}

export type PairOutcome =
    | { kind: "paired"; session: IStoredSession; user: IMobileUserInfo | undefined }
    /** The health probe failed; the pairing token was not sent. */
    | { kind: "unreachable" }
    /** 401: the code expired, was used already or is unknown. */
    | { kind: "rejected"; reason: string | undefined }
    /** The pair request itself failed on the network or timed out. The token may be spent. */
    | { kind: "offline" }
    | { kind: "failed"; status: number | undefined; message: string };

/** Options of `ISessionClient.repair`. */
export interface IRepairOptions {
    /**
     * Runs after the new server accepted the code and before the client switches to it, e.g. to
     * unmount everything that still talks to the old server, so none of it gets the new tokens.
     */
    beforeSwitch?: () => Promise<void>;
}

/** A pairing the server accepted but the client has not made live yet. */
interface IPairClaim {
    kind: "claimed";
    stored: IStoredSession;
    endpoints: IServerEndpoints;
    token: string;
}

export type SessionEndReason = "refreshRejected" | "ended";

/** Result of `changeApiBase`. Every outcome but `changed` keeps the old session as it was. */
export type ChangeAddressOutcome =
    | { kind: "changed"; session: IStoredSession }
    /** Not an address this build accepts (https only in release builds). */
    | { kind: "invalid" }
    /** The address is the current one. */
    | { kind: "unchanged" }
    /** The new address does not answer herp's health check. */
    | { kind: "unreachable" }
    /** No valid access token could be had from the current address (offline there). */
    | { kind: "currentOffline" }
    /** The new address answered, but not as the same server and user. */
    | { kind: "notVerified"; reason: "unauthorized" | "otherUser" | "failed"; status: number | undefined }
    /** The session ended or was replaced meanwhile. */
    | { kind: "sessionEnded" }
    | { kind: "failed"; message: string };

export interface IApiRequestInit {
    method?: string;
    /** JSON-serialised as the request body. */
    body?: unknown;
    /**
     * A multipart body (e.g. a file upload) sent as it is, instead of `body`: no JSON content type,
     * the runtime sets `multipart/form-data` with its boundary. Its timeout defaults to `uploadMs`.
     */
    form?: FormData;
    headers?: Record<string, string>;
    timeoutMs?: number;
    /** `x-tenant` of this request: undefined sends the session's tenant, null sends none. */
    tenant?: string | null;
}

export interface ISessionClient {
    /** Reads the stored session. A session from another installation or with a broken address is wiped. */
    restore(currentInstallTime: number | undefined): Promise<IStoredSession | undefined>;
    /** Probes the server, then exchanges the one-time token for a device session. Never retried. */
    pair(target: IMobileConnectionTarget, input: { deviceName: string; installTime?: number }): Promise<PairOutcome>;
    getSession(): IStoredSession | undefined;
    getEndpoints(): IServerEndpoints | undefined;
    /** A token valid for at least `minValidityMs` (default 30 s); refreshes single-flight when needed. */
    getAccessToken(minValidityMs?: number): Promise<IAccessGrant>;
    /** Refreshes unless the held token already differs from `staleToken` (someone refreshed meanwhile). */
    refreshAccessToken(staleToken?: string): Promise<IAccessGrant>;
    /** `<apiBase><path>` with Bearer and tenant header; one refresh and one retry on a 401 (a multipart `form` is sent again). */
    apiFetch(path: string, init?: IApiRequestInit): Promise<Response>;
    /** `apiFetch` plus JSON: throws `HttpError` on a non-2xx answer. The body is not validated. */
    apiJson<T>(path: string, init?: IApiRequestInit): Promise<T>;
    loadUserInfo(): Promise<IMobileUserInfo>;
    /**
     * Makes `tenant` the session's tenant (undefined: the server's default) and persists it. Every
     * later request sends it as `x-tenant`; requests already under way keep the old one. Rejects
     * when the store write fails (the old tenant stays) and with `SessionEndedError` when the
     * session ended or was replaced meanwhile.
     */
    setTenant(tenant: string | undefined): Promise<IStoredSession>;
    /**
     * Moves the session to another address of the **same** server and user (plan §6): the new
     * address must pass the health check and answer `GET /users/info` with the same user hid for an
     * access token obtained from the current address. Only then the address is persisted; the
     * refresh token never goes to an address that did not pass. Any failure keeps the old session.
     */
    changeApiBase(input: string): Promise<ChangeAddressOutcome>;
    /**
     * Connects with a new code (plan §6): pairs with `target` first; only when that worked,
     * `beforeSwitch` runs, the new session goes live and the old device session is logged out in
     * the background (best effort). A failed pairing keeps the old session.
     */
    repair(target: IMobileConnectionTarget, input: { deviceName: string; installTime?: number }, options?: IRepairOptions): Promise<PairOutcome>;
    /** One `GET /api/health` of the current server. */
    checkReachable(): Promise<boolean>;
    /** Best-effort server logout (5 s), and the local session is always wiped. */
    logout(): Promise<void>;
    /** Wipes the session locally and notifies `onSessionEnded`. */
    endSession(reason?: SessionEndReason): Promise<void>;
    onSessionEnded(listener: (reason: SessionEndReason) => void): () => void;
    /** Counter that changes whenever the session is replaced or ended. */
    getGeneration(): number;
}

// ── Pure helpers ───────────────────────────────────────────────────────

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** base64url → binary string; undefined on characters outside the alphabet. */
function decodeBase64Url(input: string): string | undefined {
    const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
    let bits = 0;
    let buffer = 0;
    let output = "";
    for (const char of base64) {
        if (char === "=") break;
        const value = BASE64_ALPHABET.indexOf(char);
        if (value < 0) return undefined;
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            output += String.fromCharCode((buffer >> bits) & 0xff);
        }
    }
    return output;
}

/**
 * `exp − iat` of a JWT in seconds, or undefined when the payload cannot be read. The difference is
 * what the token lives; the device clock is never compared with the server's.
 */
export function tokenLifetimeSeconds(token: string): number | undefined {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return undefined;
    const json = decodeBase64Url(parts[1]);
    if (json === undefined) return undefined;
    let payload: unknown;
    try {
        payload = JSON.parse(json);
    } catch {
        return undefined;
    }
    if (typeof payload !== "object" || payload === null) return undefined;
    const { exp, iat } = payload as Record<string, unknown>;
    if (typeof exp !== "number" || typeof iat !== "number" || !Number.isFinite(exp - iat) || exp - iat <= 0) return undefined;
    return exp - iat;
}

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The API accepts device names of 1–80 characters. */
export const MAX_DEVICE_NAME_LENGTH = 80;

export interface IDeviceNameInput {
    /** `Platform.OS`. */
    platform: string;
    /** expo-device `Device.deviceName` (user-set name on Android; generic on iOS). */
    deviceName?: string | null;
    /** expo-device `Device.modelName`, e.g. "iPhone 15 Pro". */
    modelName?: string | null;
    /** Used when neither is set, e.g. built from `Platform.constants`. */
    fallback?: string;
    /** Pairing date. */
    date: Date;
}

function cleanName(value: string | null | undefined): string {
    return typeof value === "string" ? value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim() : "";
}

/**
 * The name this phone pairs with, e.g. "iPhone 15 Pro · 15 Oct". Android prefers the user-set
 * device name; iOS only reports a generic one, so the model is used there.
 */
export function buildDeviceName(input: IDeviceNameInput): string {
    const userName = input.platform === "android" ? cleanName(input.deviceName) : "";
    const base = userName || cleanName(input.modelName) || cleanName(input.fallback) || "Phone";
    const suffix = ` · ${input.date.getDate()} ${MONTHS[input.date.getMonth()]}`;
    const room = MAX_DEVICE_NAME_LENGTH - Array.from(suffix).length;
    return Array.from(base).slice(0, room).join("").trim() + suffix;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The pair answer, validated. */
export function parsePairResponse(value: unknown): IPairResponse | undefined {
    if (!isRecord(value)) return undefined;
    const { token, refreshToken, refreshExpiresAt, tenant } = value;
    if (typeof token !== "string" || token.length === 0) return undefined;
    if (typeof refreshToken !== "string" || refreshToken.length === 0) return undefined;
    if (typeof refreshExpiresAt !== "string" || Number.isNaN(Date.parse(refreshExpiresAt))) return undefined;
    if (tenant !== undefined && typeof tenant !== "string") return undefined;
    return { token, refreshToken, refreshExpiresAt, ...(optionalString(tenant) ? { tenant: tenant as string } : {}) };
}

/** `GET /users/info` → the fields the shell shows. */
export function parseUserInfo(value: unknown): IMobileUserInfo {
    const user = isRecord(value) && isRecord(value.user) ? value.user : {};
    const info: IMobileUserInfo = {};
    const hid = optionalString(user._hid);
    const username = optionalString(user.username);
    const realName = optionalString(user.realName);
    const email = optionalString(user.email);
    const avatar = assetHidOf(user.avatar);
    if (hid) info.hid = hid;
    if (username) info.username = username;
    if (realName) info.realName = realName;
    if (email) info.email = email;
    if (avatar) info.avatar = avatar;
    return info;
}

async function readJson(response: Response): Promise<unknown> {
    try {
        const text = await response.text();
        return text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
        return undefined;
    }
}

async function httpErrorFrom(response: Response): Promise<HttpError> {
    const body = await readJson(response);
    const fields = isRecord(body) ? body : {};
    const message = optionalString(fields.message) ?? optionalString(fields.error) ?? `Request failed (${response.status})`;
    return new HttpError(response.status, message, optionalString(fields.reason));
}

/** fetch with an abort timeout and without cookies. Rejects on network errors and timeouts. */
function timedFetch(fetchFn: FetchFn, timers: ITimers, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const handle = timers.setTimeout(() => controller.abort(), timeoutMs);
    return fetchFn(url, { ...init, credentials: "omit", signal: controller.signal })
        .finally(() => timers.clearTimeout(handle));
}

/** One `GET <apiBase>/health`: true only for a 2xx with `{ status: "ok" }`. */
export async function probeHealth(fetchFn: FetchFn, apiBase: string, options: { timeoutMs?: number; timers?: ITimers } = {}): Promise<boolean> {
    try {
        const response = await timedFetch(fetchFn, options.timers ?? defaultTimers, `${apiBase}/health`, {
            method: "GET",
            headers: { Accept: "application/json" },
        }, options.timeoutMs ?? DEFAULT_TIMEOUTS.healthMs);
        if (!response.ok) return false;
        const body = await readJson(response);
        return isRecord(body) && body.status === "ok";
    } catch {
        return false;
    }
}

/**
 * Probes until the server answers or `deadlineMs` passed. The deadline runs on the timers, not
 * the clock, so a device clock change cannot stretch or cut it.
 */
export async function waitForHealth(fetchFn: FetchFn, apiBase: string, options: {
    deadlineMs: number;
    intervalMs: number;
    attemptTimeoutMs: number;
    timers: ITimers;
}): Promise<boolean> {
    let expired = false;
    const deadline = options.timers.setTimeout(() => {
        expired = true;
    }, options.deadlineMs);
    try {
        const attemptTimeout = Math.max(1, Math.min(options.attemptTimeoutMs, options.deadlineMs));
        for (;;) {
            if (await probeHealth(fetchFn, apiBase, { timeoutMs: attemptTimeout, timers: options.timers })) return true;
            if (expired) return false;
            await new Promise<void>((resolve) => options.timers.setTimeout(resolve, options.intervalMs));
            if (expired) return false;
        }
    } finally {
        options.timers.clearTimeout(deadline);
    }
}

/**
 * The API base for an address the user typed: a bare host gets `https://`, and the origin, the
 * origin with `/`, `/api` or `/mobile.html` all name `<origin>/api`. Undefined for anything else
 * or a scheme this build does not accept (http only with `allowHttp`).
 */
export function apiBaseFromAddress(input: string, options: { allowHttp?: boolean } = {}): string | undefined {
    const trimmed = input.trim();
    if (trimmed.length === 0 || /\s/.test(trimmed)) return undefined;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let url: URL;
    try {
        url = new URL(withScheme);
    } catch {
        return undefined;
    }
    if (url.username || url.password || url.search || url.hash || url.hostname === "") return undefined;
    const path = url.pathname.replace(/\/+$/, "");
    if (path !== "" && path !== MOBILE_API_PATH && path !== "/mobile.html") return undefined;
    const apiBase = `${url.origin}${MOBILE_API_PATH}`;
    return endpointsFromApiBase(apiBase, options) ? apiBase : undefined;
}

/**
 * A pasted connection string (plan §6; allowed in release builds too): surrounding whitespace is
 * dropped, then the same rules as a scanned code apply (`parseMobileConnection`, http only with
 * `allowHttp`).
 */
export function parsePastedConnection(raw: string, options: { allowHttp?: boolean } = {}): IMobileConnectionTarget | undefined {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? parseMobileConnection(trimmed, { allowHttp: options.allowHttp === true }) : undefined;
}

// ── Client ─────────────────────────────────────────────────────────────

interface IAccessState {
    token: string;
    expiresAt: number;
}

interface IInflightRefresh {
    generation: number;
    promise: Promise<IAccessGrant>;
}

export function createSessionClient(deps: ISessionClientDeps): ISessionClient {
    const now = deps.now ?? (() => Date.now());
    const timers = deps.timers ?? defaultTimers;
    const timeouts: ISessionClientTimeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
    const allowHttp = deps.allowHttp === true;
    const listeners = new Set<(reason: SessionEndReason) => void>();

    let session: IStoredSession | undefined;
    let endpoints: IServerEndpoints | undefined;
    let access: IAccessState | undefined;
    let inflight: IInflightRefresh | undefined;
    let generation = 0;
    /** The own user's hid as `/users/info` last reported it for this session. */
    let userHid: string | undefined;
    /** Tail of the serialised session writes (tenant, address). */
    let sessionWrites: Promise<unknown> = Promise.resolve();

    const toGrant = (state: IAccessState): IAccessGrant => ({
        token: state.token,
        expiresIn: Math.max(0, (state.expiresAt - now()) / 1000),
        expiresAt: state.expiresAt,
    });

    const acceptAccessToken = (token: string): IAccessState => {
        const receivedAt = now();
        const lifetimeSeconds = tokenLifetimeSeconds(token);
        const lifetimeMs = lifetimeSeconds !== undefined ? lifetimeSeconds * 1000 : FALLBACK_TOKEN_LIFETIME_MS;
        access = { token, expiresAt: receivedAt + lifetimeMs };
        return access;
    };

    const dropSession = () => {
        generation += 1;
        session = undefined;
        endpoints = undefined;
        access = undefined;
        inflight = undefined;
        userHid = undefined;
    };

    const endSession = async (reason: SessionEndReason = "ended"): Promise<void> => {
        dropSession();
        await deps.store.clear();
        for (const listener of [...listeners]) {
            try {
                listener(reason);
            } catch {
                // A failing listener must not keep the others from running.
            }
        }
    };

    const runRefresh = async (startGeneration: number, current: IStoredSession, apiBase: string): Promise<IAccessGrant> => {
        let response: Response;
        try {
            response = await timedFetch(deps.fetch, timers, `${apiBase}/users/refresh`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ refreshToken: current.refreshToken }),
            }, timeouts.requestMs);
        } catch {
            if (startGeneration !== generation) throw new SessionEndedError();
            throw new OfflineError();
        }
        // Logged out (or re-paired) while the refresh was under way: its result belongs to no one.
        if (startGeneration !== generation) throw new SessionEndedError();
        if (response.status === 401) {
            await endSession("refreshRejected");
            throw new SessionEndedError();
        }
        if (!response.ok) {
            throw new OfflineError(`Refresh failed (${response.status})`, response.status);
        }
        const body = await readJson(response);
        if (startGeneration !== generation) throw new SessionEndedError();
        if (!isRecord(body) || typeof body.token !== "string" || body.token.length === 0) {
            throw new OfflineError("Refresh answered without a token", response.status);
        }
        return toGrant(acceptAccessToken(body.token));
    };

    const refresh = (): Promise<IAccessGrant> => {
        if (inflight && inflight.generation === generation) return inflight.promise;
        const current = session;
        const apiBase = endpoints?.apiBase;
        if (!current || !apiBase) return Promise.reject(new SessionEndedError());
        const startGeneration = generation;
        const promise = runRefresh(startGeneration, current, apiBase).finally(() => {
            if (inflight?.promise === promise) inflight = undefined;
        });
        inflight = { generation: startGeneration, promise };
        return promise;
    };

    const getAccessToken = async (minValidityMs: number = DEFAULT_MIN_TOKEN_VALIDITY_MS): Promise<IAccessGrant> => {
        if (!session) throw new SessionEndedError();
        if (access && access.expiresAt - now() > minValidityMs) return toGrant(access);
        return refresh();
    };

    const refreshAccessToken = async (staleToken?: string): Promise<IAccessGrant> => {
        if (!session) throw new SessionEndedError();
        if (staleToken !== undefined && access && access.token !== staleToken && access.expiresAt > now()) {
            return toGrant(access);
        }
        return refresh();
    };

    const send = (url: string, token: string, init: IApiRequestInit, tenant: string | undefined): Promise<Response> => {
        const headers: Record<string, string> = { Accept: "application/json", ...init.headers, Authorization: `Bearer ${token}` };
        delete headers[TENANT_HEADER];
        if (tenant) headers[TENANT_HEADER] = tenant;
        let body: string | FormData | undefined;
        if (init.form !== undefined) {
            // A content type without the runtime's boundary would break the multipart body.
            for (const name of Object.keys(headers)) {
                if (name.toLowerCase() === "content-type") delete headers[name];
            }
            body = init.form;
        } else if (init.body !== undefined) {
            headers["Content-Type"] = "application/json";
            body = JSON.stringify(init.body);
        }
        const timeoutMs = init.timeoutMs ?? (init.form !== undefined ? timeouts.uploadMs : timeouts.requestMs);
        return timedFetch(deps.fetch, timers, url, { method: init.method ?? "GET", headers, ...(body !== undefined ? { body } : {}) }, timeoutMs)
            .catch(() => {
                throw new OfflineError();
            });
    };

    const apiFetch = async (path: string, init: IApiRequestInit = {}): Promise<Response> => {
        // Only paths below the API base: the token never goes to another host.
        if (!path.startsWith("/") || path.startsWith("//")) throw new Error(`apiFetch needs an absolute path, got "${path}"`);
        const grant = await getAccessToken();
        const apiBase = endpoints?.apiBase;
        if (!apiBase) throw new SessionEndedError();
        const tenant = init.tenant === null ? undefined : init.tenant ?? session?.tenant;
        const startGeneration = generation;
        const first = await send(apiBase + path, grant.token, init, tenant);
        if (first.status !== 401) return first;
        const fresh = await refreshAccessToken(grant.token);
        // Re-paired meanwhile: the fresh token belongs to another server than `apiBase`.
        if (startGeneration !== generation) throw new SessionEndedError();
        return send(apiBase + path, fresh.token, init, tenant);
    };

    const apiJson = async <T>(path: string, init?: IApiRequestInit): Promise<T> => {
        const response = await apiFetch(path, init);
        if (!response.ok) throw await httpErrorFrom(response);
        return await readJson(response) as T;
    };

    /**
     * Health probe and `POST /users/pair` only: the client's own session stays untouched, so a
     * failure (or a caller that still has to tidy up) keeps everything as it was.
     */
    const claimPairing = async (target: IMobileConnectionTarget, input: { deviceName: string; installTime?: number }): Promise<IPairClaim | Exclude<PairOutcome, { kind: "paired" }>> => {
        const targetEndpoints = endpointsFromApiBase(target.apiBase, { allowHttp });
        if (!targetEndpoints) return { kind: "failed", status: undefined, message: "Invalid server address" };

        // Never spend the one-time token while the server is out of reach (or iOS still asks for
        // local network access).
        const reachable = await waitForHealth(deps.fetch, targetEndpoints.apiBase, {
            deadlineMs: timeouts.pairProbeDeadlineMs,
            intervalMs: timeouts.probeIntervalMs,
            attemptTimeoutMs: timeouts.healthMs,
            timers,
        });
        if (!reachable) return { kind: "unreachable" };

        const deviceName = cleanName(input.deviceName).slice(0, MAX_DEVICE_NAME_LENGTH) || "Phone";
        let response: Response;
        try {
            response = await timedFetch(deps.fetch, timers, `${targetEndpoints.apiBase}/users/pair`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ token: target.token, deviceName }),
            }, timeouts.pairMs);
        } catch {
            return { kind: "offline" };
        }
        if (response.status === 401) {
            const body = await readJson(response);
            return { kind: "rejected", reason: isRecord(body) ? optionalString(body.reason) : undefined };
        }
        if (!response.ok) {
            const error = await httpErrorFrom(response);
            return { kind: "failed", status: response.status, message: error.message };
        }
        const paired = parsePairResponse(await readJson(response));
        if (!paired) return { kind: "failed", status: response.status, message: "Unexpected pairing answer" };

        const stored: IStoredSession = {
            v: 1,
            name: target.name,
            apiBase: targetEndpoints.apiBase,
            ...(target.ssid ? { ssid: target.ssid } : {}),
            deviceName,
            refreshToken: paired.refreshToken,
            refreshExpiresAt: paired.refreshExpiresAt,
            ...(paired.tenant ? { tenant: paired.tenant } : {}),
            ...(input.installTime !== undefined ? { installTime: input.installTime } : {}),
        };
        return { kind: "claimed", stored, endpoints: targetEndpoints, token: paired.token };
    };

    /**
     * Persists a claimed pairing and makes it the live session, in the session write queue so an
     * earlier tenant write never lands on top of it. A failed store write keeps the old session.
     */
    const activatePairing = (claim: IPairClaim): Promise<Exclude<PairOutcome, { kind: "paired" }> | undefined> =>
        queueSessionWrite(async () => {
            try {
                await deps.store.save(claim.stored);
            } catch {
                return { kind: "failed", status: undefined, message: "Could not store the session on this device" } as const;
            }
            dropSession();
            session = claim.stored;
            endpoints = claim.endpoints;
            acceptAccessToken(claim.token);
            return undefined;
        });

    const loadPairedUser = async (): Promise<IMobileUserInfo | undefined> => {
        try {
            return await loadUserInfo();
        } catch {
            return undefined;
        }
    };

    const pair = async (target: IMobileConnectionTarget, input: { deviceName: string; installTime?: number }): Promise<PairOutcome> => {
        const claim = await claimPairing(target, input);
        if (claim.kind !== "claimed") return claim;
        const refused = await activatePairing(claim);
        if (refused) return refused;
        return { kind: "paired", session: claim.stored, user: await loadPairedUser() };
    };

    const loadUserInfo = async (): Promise<IMobileUserInfo> => {
        const startGeneration = generation;
        const info = parseUserInfo(await apiJson<unknown>("/users/info"));
        if (startGeneration === generation && info.hid) userHid = info.hid;
        return info;
    };

    const restore = async (currentInstallTime: number | undefined): Promise<IStoredSession | undefined> => {
        const stored = await deps.store.load();
        if (!stored) return undefined;
        const storedEndpoints = endpointsFromApiBase(stored.apiBase, { allowHttp });
        if (!storedEndpoints || isFromOtherInstallation(stored, currentInstallTime)) {
            await deps.store.clear();
            return undefined;
        }
        dropSession();
        session = stored;
        endpoints = storedEndpoints;
        return stored;
    };

    const writeTenant = async (tenant: string | undefined): Promise<IStoredSession> => {
        const current = session;
        if (!current) throw new SessionEndedError();
        if (current.tenant === tenant) return current;
        const startGeneration = generation;
        const next: IStoredSession = { ...current };
        if (tenant !== undefined) next.tenant = tenant;
        else delete next.tenant;
        await deps.store.save(next);
        if (startGeneration !== generation) {
            // Logged out or re-paired while the write ran: the store must hold the live state again.
            if (session) await deps.store.save(session).catch(() => undefined);
            else await deps.store.clear();
            throw new SessionEndedError();
        }
        session = next;
        return next;
    };

    const queueSessionWrite = <T>(write: () => Promise<T>): Promise<T> => {
        const result = sessionWrites.then(write);
        sessionWrites = result.catch(() => undefined);
        return result;
    };

    const setTenant = (tenant: string | undefined): Promise<IStoredSession> => {
        if (tenant !== undefined && (typeof tenant !== "string" || tenant.trim().length === 0 || tenant !== tenant.trim())) {
            return Promise.reject(new Error("Invalid tenant"));
        }
        // One write at a time, so a later switch never lands under an earlier one. A switch asked
        // for under a session that was replaced meanwhile never lands on the new one.
        const callGeneration = generation;
        return queueSessionWrite(() => {
            if (callGeneration !== generation) return Promise.reject(new SessionEndedError());
            return writeTenant(tenant);
        });
    };

    const verifyAddress = async (target: IServerEndpoints, token: string): Promise<ChangeAddressOutcome | undefined> => {
        let response: Response;
        try {
            // Only the short-lived access token goes to the unverified address: no refresh token,
            // no retry with a refreshed one.
            response = await timedFetch(deps.fetch, timers, `${target.apiBase}/users/info`, {
                method: "GET",
                headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
            }, timeouts.requestMs);
        } catch {
            return { kind: "unreachable" };
        }
        if (response.status === 401 || response.status === 403) return { kind: "notVerified", reason: "unauthorized", status: response.status };
        if (!response.ok) return { kind: "notVerified", reason: "failed", status: response.status };
        const info = parseUserInfo(await readJson(response));
        if (!info.hid || info.hid !== userHid) return { kind: "notVerified", reason: "otherUser", status: response.status };
        return undefined;
    };

    const changeApiBase = async (input: string): Promise<ChangeAddressOutcome> => {
        if (!session || !endpoints) return { kind: "sessionEnded" };
        const apiBase = apiBaseFromAddress(input, { allowHttp });
        const target = apiBase ? endpointsFromApiBase(apiBase, { allowHttp }) : undefined;
        if (!target) return { kind: "invalid" };
        if (target.apiBase === endpoints.apiBase) return { kind: "unchanged" };
        const startGeneration = generation;

        if (!await probeHealth(deps.fetch, target.apiBase, { timeoutMs: timeouts.healthMs, timers })) return { kind: "unreachable" };

        // A valid access token from the current address (a refresh, if needed, runs there under the
        // single-flight lock), and the user it belongs to.
        let grant: IAccessGrant;
        try {
            grant = await getAccessToken();
            if (!userHid) await loadUserInfo();
        } catch (error) {
            if (error instanceof SessionEndedError) return { kind: "sessionEnded" };
            if (error instanceof OfflineError) return { kind: "currentOffline" };
            return { kind: "failed", message: error instanceof Error ? error.message : "Could not check the current address" };
        }
        if (startGeneration !== generation) return { kind: "sessionEnded" };
        if (!userHid) return { kind: "failed", message: "The current server did not name the user" };

        const refused = await verifyAddress(target, grant.token);
        if (refused) return refused;
        if (startGeneration !== generation) return { kind: "sessionEnded" };

        try {
            return await queueSessionWrite(async () => {
                const current = session;
                if (!current || startGeneration !== generation) throw new SessionEndedError();
                const next: IStoredSession = { ...current, apiBase: target.apiBase };
                await deps.store.save(next);
                if (startGeneration !== generation) {
                    if (session) await deps.store.save(session).catch(() => undefined);
                    else await deps.store.clear();
                    throw new SessionEndedError();
                }
                session = next;
                endpoints = target;
                return { kind: "changed", session: next } satisfies ChangeAddressOutcome;
            });
        } catch (error) {
            if (error instanceof SessionEndedError) return { kind: "sessionEnded" };
            return { kind: "failed", message: "Could not store the new address on this device" };
        }
    };

    const repair = async (
        target: IMobileConnectionTarget,
        input: { deviceName: string; installTime?: number },
        options: IRepairOptions = {},
    ): Promise<PairOutcome> => {
        const previous = session;
        const previousApiBase = endpoints?.apiBase;
        const claim = await claimPairing(target, input);
        if (claim.kind !== "claimed") return claim;
        // Everything that still holds the old server's origin goes before the client hands out the
        // new server's tokens.
        if (options.beforeSwitch) await options.beforeSwitch();
        const refused = await activatePairing(claim);
        if (refused) return refused;
        if (previous && previousApiBase) {
            // The old device row goes, in the background; its refresh token only ever goes back to
            // the address it came from.
            timedFetch(deps.fetch, timers, `${previousApiBase}/users/logout`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ refreshToken: previous.refreshToken }),
            }, timeouts.logoutMs).catch(() => {
                // Offline: the old device row stays until it expires or an admin revokes it.
            });
        }
        return { kind: "paired", session: claim.stored, user: await loadPairedUser() };
    };

    const logout = async (): Promise<void> => {
        const current = session;
        const apiBase = endpoints?.apiBase;
        dropSession();
        await deps.store.clear();
        if (!current || !apiBase) return;
        try {
            await timedFetch(deps.fetch, timers, `${apiBase}/users/logout`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ refreshToken: current.refreshToken }),
            }, timeouts.logoutMs);
        } catch {
            // Offline: the device row stays until it expires or an admin revokes it.
        }
    };

    return {
        restore,
        pair,
        getSession: () => session,
        getEndpoints: () => endpoints,
        getAccessToken,
        refreshAccessToken,
        apiFetch,
        apiJson,
        loadUserInfo,
        setTenant,
        changeApiBase,
        repair,
        checkReachable: async () => {
            const apiBase = endpoints?.apiBase;
            return apiBase ? probeHealth(deps.fetch, apiBase, { timeoutMs: timeouts.healthMs, timers }) : false;
        },
        logout,
        endSession,
        onSessionEnded: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        getGeneration: () => generation,
    };
}
