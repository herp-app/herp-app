/**
 * @file Asset images (tenant logo, user avatar) loaded from `<apiBase>/assets/<hid>/preview` with a
 * Bearer header. Pure module: the value-shape helpers and the load state machine that
 * `components/AuthenticatedImage.tsx` drives.
 *
 * Value shapes: an asset field (`FieldAsset`) stores the asset hid string; a populated answer
 * carries the asset record `{ _hid, ... }` instead, and a `_hid` may itself be populated. Both
 * are accepted. A multiple field (`items: asset`) yields its first asset.
 */

/** `<Type>.<24 hex>`: the only shape that goes into a URL path. */
const HID_PATTERN = /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-f]{24}$/;

const MAX_NESTING = 4;

function hidOf(value: unknown, depth: number): string | undefined {
    if (depth > MAX_NESTING || value === null || value === undefined) return undefined;
    if (typeof value === "string") {
        const trimmed = value.trim();
        return HID_PATTERN.test(trimmed) ? trimmed : undefined;
    }
    if (Array.isArray(value)) {
        for (const item of value) {
            const hid = hidOf(item, depth + 1);
            if (hid) return hid;
        }
        return undefined;
    }
    if (typeof value === "object") {
        return hidOf((value as { _hid?: unknown })._hid, depth + 1);
    }
    return undefined;
}

/** The asset hid of an asset field value (hid string, populated record, or a list of either). */
export function assetHidOf(value: unknown): string | undefined {
    return hidOf(value, 0);
}

/**
 * API path (below the API base) of an asset's cached preview image. A replaced file keeps its
 * hid and so its URL, and the native image caches (Fresco on Android, RCTImageCache on iOS) key by
 * URL only and ignore `no-cache`; `version` (e.g. once per home session) makes them load again.
 * The server ignores the query; the token never goes into it.
 */
export function assetPreviewPath(assetHid: string, version?: string): string {
    const path = `/assets/${encodeURIComponent(assetHid)}/preview`;
    return version ? `${path}?v=${encodeURIComponent(version)}` : path;
}

/**
 * The `x-tenant` an image request sends: a tenant hid, or `null` for none (the server then uses
 * its default tenant).
 */
export type ImageTenant = string | null;

/**
 * The tenant scopes an asset preview is tried in, in order. Assets are tenant-scoped and the
 * preview route answers only in the asset's own tenant, which the shell cannot know. The web
 * loads previews with a plain `<img>`, which sends no tenant header, so that comes first; then
 * the given hints (e.g. the tenant a logo belongs to, the active tenant). Duplicates are dropped.
 */
export function imageTenantAttempts(...hints: ReadonlyArray<string | undefined>): ImageTenant[] {
    const attempts: ImageTenant[] = [null];
    for (const hint of hints) {
        if (typeof hint === "string" && hint.length > 0 && !attempts.includes(hint)) attempts.push(hint);
    }
    return attempts;
}

/** How the images of one home session reload (see `AuthenticatedImage`). */
export interface IImageRefresh {
    /** Cache version in the preview URL. */
    version: string;
    /** Changes after each successful home refresh: images that got no answer try again. */
    retrySignal: number;
}

/** Stable identity of an attempt list, for keying a loader. */
export function imageAttemptsKey(attempts: readonly ImageTenant[]): string {
    return attempts.map((tenant) => tenant ?? "-").join(",");
}

// ── Load state machine ─────────────────────────────────────────────────

/**
 * - `token`: getting a token for the current attempt.
 * - `loading`: the native image loads with that token.
 * - `probing`: the image failed; one authenticated GET (which refreshes once on a 401) tells a
 *   stale token apart from an asset this tenant scope does not serve.
 * - `stalled`: no answer (offline, timeout, the refresh failed transiently). The fallback shows
 *   and a `retry` (the next home refresh) starts the same attempt again.
 * - `loaded` / `failed`: the fallback shows unless `loaded`. `failed` is final.
 */
export type ImageLoadState =
    | { phase: "token"; attempts: number; attempt: number; probed: boolean }
    | { phase: "loading"; attempts: number; attempt: number; token: string; probed: boolean }
    | { phase: "probing"; attempts: number; attempt: number }
    | { phase: "stalled"; attempts: number; attempt: number }
    | { phase: "loaded"; attempts: number; attempt: number; token: string; probed: boolean }
    | { phase: "failed" };

/** What the probe found out. */
export type ImageProbeResult =
    /** 2xx: the asset is there; the image failed on a stale token. Load again with a fresh one. */
    | "ok"
    /** Another answer: this tenant scope does not serve the asset. Try the next scope. */
    | "unavailable"
    /** No answer (offline, timeout, the refresh failed transiently): retry later. */
    | "offline"
    /** Still 401 after the refresh, or the session is over: give up. */
    | "denied";

export type ImageLoadEvent =
    | { type: "token"; token: string }
    /** `transient`: offline or a 5xx of the refresh, retry later; otherwise final. */
    | { type: "tokenFailed"; transient: boolean }
    | { type: "loaded" }
    | { type: "error" }
    | { type: "probe"; result: ImageProbeResult }
    /** Try a stalled attempt again. */
    | { type: "retry" };

export const IMAGE_FAILED: ImageLoadState = Object.freeze({ phase: "failed" });

export function initialImageLoad(attempts: number): ImageLoadState {
    return attempts > 0 ? { phase: "token", attempts, attempt: 0, probed: false } : IMAGE_FAILED;
}

/** The probe's verdict for an HTTP status. */
export function probeResultOf(status: number): ImageProbeResult {
    if (status >= 200 && status < 300) return "ok";
    if (status === 401) return "denied";
    // A gateway or rate limit answer says nothing about the asset (a wrong tenant answers 404/500).
    if (status === 429 || status === 502 || status === 503 || status === 504) return "offline";
    return "unavailable";
}

function nextAttempt(attempts: number, attempt: number): ImageLoadState {
    return attempt + 1 < attempts ? { phase: "token", attempts, attempt: attempt + 1, probed: false } : IMAGE_FAILED;
}

export function imageLoadReducer(state: ImageLoadState, event: ImageLoadEvent): ImageLoadState {
    switch (state.phase) {
        case "token":
            if (event.type === "token") return { phase: "loading", attempts: state.attempts, attempt: state.attempt, token: event.token, probed: state.probed };
            if (event.type === "tokenFailed") return event.transient ? { phase: "stalled", attempts: state.attempts, attempt: state.attempt } : IMAGE_FAILED;
            return state;
        case "loading":
            if (event.type === "loaded") return { phase: "loaded", attempts: state.attempts, attempt: state.attempt, token: state.token, probed: state.probed };
            if (event.type === "error") {
                // A second failure right after a good probe is no token problem: next scope.
                return state.probed ? nextAttempt(state.attempts, state.attempt) : { phase: "probing", attempts: state.attempts, attempt: state.attempt };
            }
            return state;
        case "probing":
            if (event.type !== "probe") return state;
            if (event.result === "ok") return { phase: "token", attempts: state.attempts, attempt: state.attempt, probed: true };
            if (event.result === "unavailable") return nextAttempt(state.attempts, state.attempt);
            if (event.result === "offline") return { phase: "stalled", attempts: state.attempts, attempt: state.attempt };
            return IMAGE_FAILED;
        case "stalled":
            return event.type === "retry" ? { phase: "token", attempts: state.attempts, attempt: state.attempt, probed: false } : state;
        case "loaded":
        case "failed":
            return state;
    }
}
