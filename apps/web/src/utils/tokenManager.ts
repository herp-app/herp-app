import axios from "axios";
import Config from "../Config";

/**
 * @file The web client's access token: held in memory, attached as Bearer to every axios request,
 * refreshed single-flight before it expires or once after a 401. Desktop refreshes through the
 * refresh cookie; a page without cookies (the mobile entry in the phone's WebView) plugs in its
 * own refresh via `setRefreshHandler`. Only a 401 ends the session — a 503 or a network error
 * keeps it.
 */

declare module "axios" {
    interface AxiosRequestConfig {
        /** Set once a request has been retried after a 401, so it is retried at most once. */
        herpAuthRetried?: boolean;
    }
}

/** What a pluggable refresh (e.g. the mobile shell bridge) hands back: the token and its remaining lifetime in seconds. */
export type AccessTokenGrant = {
    token: string;
    expiresIn: number;
};

export type RefreshHandler = () => Promise<AccessTokenGrant | undefined>;

const listener: {
    tokenRefresh: ((token: string) => void)[];
    tokenInvalid: (() => void)[];
} = {
    tokenInvalid: [],
    tokenRefresh: [],
};

let accessToken = "";
/** Local epoch ms at which the current token expires; undefined when unknown. */
let accessTokenExpiresAt: number | undefined;
let refreshHandler: RefreshHandler | undefined;
let refreshInFlight: Promise<string | undefined> | undefined;

const REFRESH_PATH = "/users/refresh";

function currentPath(): string {
    return typeof window !== "undefined" ? window.location.pathname : "";
}

function isMobileEntry(): boolean {
    return currentPath() === "/mobile.html";
}

/**
 * Paths on which no cookie refresh happens on its own: /install runs unauthenticated, and the
 * mobile entry gets its tokens only from the shell.
 */
function skipsCookieRefresh(): boolean {
    const path = currentPath();
    return path === "/install" || path === "/mobile.html";
}

/** Lifetime (exp - iat) of a JWT in ms, or undefined when the token cannot be read. */
function readTokenLifetimeMs(token: string): number | undefined {
    const payload = token.split(".")[1];
    if (!payload || typeof atob !== "function") {
        return undefined;
    }
    try {
        const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        const claims: unknown = JSON.parse(atob(padded));
        if (typeof claims !== "object" || claims === null) {
            return undefined;
        }
        const exp: unknown = Reflect.get(claims, "exp");
        const iat: unknown = Reflect.get(claims, "iat");
        if (typeof exp !== "number" || typeof iat !== "number" || !(exp > iat)) {
            return undefined;
        }
        return (exp - iat) * 1000;
    } catch {
        return undefined;
    }
}

function notifyTokenInvalid() {
    for (const callback of [...listener.tokenInvalid]) {
        callback();
    }
}

axios.interceptors.request.use(request => {
    if (accessToken) {
        request.headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return request;
}, (error: unknown) => {
    return Promise.reject(error);
});

axios.interceptors.response.use((response) => {
    return response;
}, async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) {
        return Promise.reject(error);
    }

    const config = error.config;

    // The cookie refresh itself was refused: the session is gone.
    if (config?.url?.endsWith(REFRESH_PATH)) {
        notifyTokenInvalid();
        return;
    }

    // Retry once per request — a second 401 is final, never a refresh loop.
    if (!config || config.herpAuthRetried) {
        return Promise.reject(error);
    }
    config.herpAuthRetried = true;

    const token = await refreshToken();
    if (token) {
        config.headers['Authorization'] = `Bearer ${token}`;
        return axios(config);
    }

    return Promise.reject(error);
});


export function onTokenRefreshListener(callback: (token: string) => void) {
    listener.tokenRefresh.push(callback);
}

export function offTokenRefreshListener(callback: (token: string) => void) {
    const index = listener.tokenRefresh.findIndex(c => c === callback);
    if (index >= 0) {
        listener.tokenRefresh.splice(index, 1);
    }
}

export function onTokenInvalidListener(callback: () => void) {
    listener.tokenInvalid.push(callback);
}

export function offTokenInvalidListener(callback: () => void) {
    const index = listener.tokenInvalid.findIndex(c => c === callback);
    if (index >= 0) {
        listener.tokenInvalid.splice(index, 1);
    }
}

/**
 * Stores a new access token and notifies the tokenRefresh listeners.
 *
 * `expiresIn` is the remaining lifetime in seconds as the caller measured it (the mobile shell).
 * Without it the token is taken as just minted (cookie refresh, login) and lives exp - iat. Both
 * are anchored to the local receive time, so a skewed device clock does not matter.
 */
export function setAccessToken(token: string, expiresIn?: number): void {
    const receivedAt = Date.now();
    accessToken = token;
    if (expiresIn !== undefined && Number.isFinite(expiresIn) && expiresIn > 0) {
        accessTokenExpiresAt = receivedAt + expiresIn * 1000;
    } else {
        const lifetime = readTokenLifetimeMs(token);
        accessTokenExpiresAt = lifetime === undefined ? undefined : receivedAt + lifetime;
    }

    for (const callback of [...listener.tokenRefresh]) {
        callback(token);
    }
}

/**
 * Plugs in a refresh that replaces the cookie POST (the mobile shell hands out tokens).
 * Pass undefined to fall back to the cookie refresh.
 */
export function setRefreshHandler(handler: RefreshHandler | undefined): void {
    refreshHandler = handler;
}

async function performRefresh(): Promise<string | undefined> {
    const handler = refreshHandler;
    if (handler) {
        try {
            const grant = await handler();
            if (grant?.token) {
                setAccessToken(grant.token, grant.expiresIn);
                return grant.token;
            }
        } catch {
            // The shell could not deliver a token (offline, session ended) — it owns sign-out.
        }
        return undefined;
    }

    // The mobile entry never falls back to the cookie.
    if (isMobileEntry()) {
        return undefined;
    }

    try {
        const authToken = await axios.post<{ token?: string } | undefined>(`${Config.backend_uri}${REFRESH_PATH}`, {});
        const token = authToken?.data?.token;
        if (token) {
            setAccessToken(token);
            return token;
        }
    } catch (e: unknown) {
        // Only a 401 ends the session. A 503 (the server could not check the token) or a network
        // error says nothing about the token, so the session stays and the next refresh retries.
        if (axios.isAxiosError(e) && e.response?.status === 401) {
            notifyTokenInvalid();
        }
    }
    return undefined;
}

/** Single-flight: concurrent callers share one refresh. */
export function refreshToken(): Promise<string | undefined> {
    if (!refreshInFlight) {
        refreshInFlight = performRefresh().finally(() => {
            refreshInFlight = undefined;
        });
    }
    return refreshInFlight;
}

/**
 * The current token when it is valid for at least `minValidityMs`, otherwise a refreshed one.
 * Resolves undefined when no token can be had; never rejects. Without a token and without a
 * refresh handler it makes no cookie POST on /mobile.html (or /install).
 */
export async function getFreshAccessToken(minValidityMs = 20000): Promise<string | undefined> {
    if (accessToken && accessTokenExpiresAt !== undefined && accessTokenExpiresAt - Date.now() >= minValidityMs) {
        return accessToken;
    }
    if (!accessToken && !refreshHandler && skipsCookieRefresh()) {
        return undefined;
    }
    return refreshToken();
}

// perform refreshToken once to get accessToken from stored cookie.
// Exposed as a promise so the UI can wait for it before deciding between LoginForm and authenticated UI.
// Skipped on /install — that flow runs unauthenticated and a refresh would only produce noise
// (failed /users/refresh, error toasts, server errors when the system isn't installed yet) —
// and on /mobile.html, whose tokens come from the shell.
export const initialAuthPromise: Promise<void> = skipsCookieRefresh()
    ? Promise.resolve()
    : refreshToken().then(() => undefined, () => undefined);

export function getAccessToken() {
    return accessToken;
}

/**
 * Drops the in-memory access token. The request interceptor above injects it
 * into every request, so without this a signed-out session would keep talking
 * to the API as the previous user until the token expires.
 */
export function clearAccessToken() {
    accessToken = "";
    accessTokenExpiresAt = undefined;
}


export async function login(data: {
    email: string;
    password: string;
    remember: boolean;
    deviceName: string;
},): Promise<string | undefined> {
    const authToken = await axios.post<{token: string}>(Config.backend_uri + '/users/login',
        data,
        {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
            },
        }
    );

    if (authToken?.data?.token) {
        setAccessToken(authToken.data.token);
        return authToken.data.token;
    }
}
