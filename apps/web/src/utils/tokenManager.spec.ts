import { afterEach, describe, expect, it, vi } from "vitest";
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";

/**
 * @file Unit tests of the token manager: cookie refresh on desktop, the pluggable refresh handler,
 * single-flight refresh, one retry per 401, expiry tracking from the remaining lifetime, no cookie
 * refresh on `/mobile.html` and `/install`, and 503/network errors keeping the session.
 */

type TokenManager = typeof import("./tokenManager");
type Route = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse> | AxiosResponse;

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown = {}): AxiosResponse {
    const response: AxiosResponse = { data, status, statusText: String(status), headers: {}, config };
    if (status >= 400) {
        throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, undefined, response);
    }
    return response;
}

function base64Url(value: object): string {
    return btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** An unsigned JWT-shaped token with the given lifetime — the client only reads exp - iat. */
function jwt(lifetimeSeconds: number, iat = 1_000_000): string {
    return `${base64Url({ alg: "none" })}.${base64Url({ iat, exp: iat + lifetimeSeconds })}.sig`;
}

/**
 * Loads a fresh tokenManager on the given path. axios is shared across module reloads, so the
 * interceptors of earlier copies are cleared first and the adapter is set before the import,
 * because the module may refresh at load time.
 */
async function load(path: string, route: Route = config => respond(config, 404)) {
    window.history.replaceState(null, "", path);
    axios.interceptors.request.clear();
    axios.interceptors.response.clear();
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => route(config));
    axios.defaults.adapter = adapter;
    vi.resetModules();
    const tm: TokenManager = await import("./tokenManager");
    await tm.initialAuthPromise;
    const calls = (suffix: string) => adapter.mock.calls.filter(([config]) => config.url?.endsWith(suffix)).length;
    return { tm, adapter, calls };
}

afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, "", "/");
});

describe("tokenManager", () => {
    it("refreshes from the cookie on load on desktop", async () => {
        const token = jwt(180);
        const { tm, calls } = await load("/", config =>
            config.url?.endsWith("/users/refresh") ? respond(config, 200, { token }) : respond(config, 404));

        expect(calls("/users/refresh")).toBe(1);
        expect(tm.getAccessToken()).toBe(token);
    });

    it("tells the tokenInvalid listeners when the cookie refresh is refused", async () => {
        const { tm } = await load("/install", config => respond(config, 401));
        const invalid = vi.fn();
        tm.onTokenInvalidListener(invalid);

        await expect(tm.refreshToken()).resolves.toBeUndefined();
        expect(invalid).toHaveBeenCalledTimes(1);
    });

    it("keeps the session when the cookie refresh answers 503 or the network fails", async () => {
        let failure: "503" | "network" = "503";
        const { tm } = await load("/install", config => {
            if (failure === "network") {
                throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
            }
            return respond(config, 503);
        });
        const invalid = vi.fn();
        tm.onTokenInvalidListener(invalid);
        tm.setAccessToken("kept", 60);

        await expect(tm.refreshToken()).resolves.toBeUndefined();
        failure = "network";
        await expect(tm.refreshToken()).resolves.toBeUndefined();

        expect(invalid).not.toHaveBeenCalled();
        expect(tm.getAccessToken()).toBe("kept");
    });

    it("uses the refresh handler instead of the cookie POST and notifies the listeners", async () => {
        const { tm, calls } = await load("/install");
        const refreshed = vi.fn();
        tm.onTokenRefreshListener(refreshed);
        tm.setRefreshHandler(async () => ({ token: "shell-token", expiresIn: 120 }));

        await expect(tm.refreshToken()).resolves.toBe("shell-token");
        expect(tm.getAccessToken()).toBe("shell-token");
        expect(refreshed).toHaveBeenCalledWith("shell-token");
        expect(calls("/users/refresh")).toBe(0);
    });

    it("runs a single refresh for concurrent callers", async () => {
        const { tm } = await load("/install");
        let release: (grant: { token: string; expiresIn: number }) => void = () => undefined;
        const handler = vi.fn(() => new Promise<{ token: string; expiresIn: number }>(resolve => { release = resolve; }));
        tm.setRefreshHandler(handler);

        const first = tm.refreshToken();
        const second = tm.refreshToken();
        const fresh = tm.getFreshAccessToken();
        release({ token: "once", expiresIn: 60 });

        await expect(Promise.all([first, second, fresh])).resolves.toEqual(["once", "once", "once"]);
        expect(handler).toHaveBeenCalledTimes(1);

        // A later refresh starts a new flight.
        handler.mockResolvedValueOnce({ token: "twice", expiresIn: 60 });
        await expect(tm.refreshToken()).resolves.toBe("twice");
        expect(handler).toHaveBeenCalledTimes(2);
    });

    it("treats a handler failure as no token", async () => {
        const { tm } = await load("/install");
        tm.setRefreshHandler(async () => { throw new Error("offline"); });

        await expect(tm.refreshToken()).resolves.toBeUndefined();
    });

    it("retries a 401 once with the refreshed token", async () => {
        const { tm, calls } = await load("/install", config => {
            if (config.url?.endsWith("/things")) {
                return config.headers.Authorization === "Bearer good" ? respond(config, 200, { ok: true }) : respond(config, 401);
            }
            return respond(config, 404);
        });
        tm.setAccessToken("stale", 60);
        tm.setRefreshHandler(async () => ({ token: "good", expiresIn: 60 }));

        const response = await axios.get("/api/things");

        expect(response.data).toEqual({ ok: true });
        expect(calls("/things")).toBe(2);
    });

    it("retries a 401 exactly once per request", async () => {
        const { tm, calls } = await load("/install", config => respond(config, 401));
        tm.setAccessToken("stale", 60);
        const handler = vi.fn(async () => ({ token: "still-refused", expiresIn: 60 }));
        tm.setRefreshHandler(handler);

        await expect(axios.get("/api/things")).rejects.toMatchObject({ response: { status: 401 } });
        expect(calls("/things")).toBe(2);
        expect(handler).toHaveBeenCalledTimes(1);

        // The flag is per request: the next request gets its own single retry.
        await expect(axios.get("/api/things")).rejects.toMatchObject({ response: { status: 401 } });
        expect(calls("/things")).toBe(4);
    });

    it("keeps a shell token until it is about to expire, measured from its remaining lifetime", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(0);
        const { tm } = await load("/mobile.html");
        const handler = vi.fn(async () => ({ token: "renewed", expiresIn: 180 }));
        tm.setRefreshHandler(handler);

        // A stored token 150 s into its 180 s life: its own exp - iat must not count.
        const stored = jwt(180);
        tm.setAccessToken(stored, 30);

        vi.setSystemTime(9_000);
        await expect(tm.getFreshAccessToken()).resolves.toBe(stored);
        expect(handler).not.toHaveBeenCalled();

        vi.setSystemTime(11_000);
        await expect(tm.getFreshAccessToken()).resolves.toBe("renewed");
        expect(handler).toHaveBeenCalledTimes(1);

        // The renewed token is fresh for 180 - 20 s.
        vi.setSystemTime(11_000 + 150_000);
        await expect(tm.getFreshAccessToken()).resolves.toBe("renewed");
        vi.setSystemTime(11_000 + 165_000);
        await expect(tm.getFreshAccessToken(20_000)).resolves.toBe("renewed");
        expect(handler).toHaveBeenCalledTimes(2);
    });

    it("takes a token without expiresIn as just minted (exp - iat)", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(0);
        const { tm } = await load("/install");
        const handler = vi.fn(async () => ({ token: "renewed", expiresIn: 180 }));
        tm.setRefreshHandler(handler);
        const minted = jwt(180);
        tm.setAccessToken(minted);

        vi.setSystemTime(159_000);
        await expect(tm.getFreshAccessToken()).resolves.toBe(minted);
        vi.setSystemTime(161_000);
        await expect(tm.getFreshAccessToken()).resolves.toBe("renewed");
        expect(handler).toHaveBeenCalledTimes(1);
    });

    it("makes no refresh and no cookie POST on /mobile.html before a handler exists", async () => {
        const { tm, adapter } = await load("/mobile.html", config => respond(config, 200, { token: "cookie" }));

        expect(adapter).not.toHaveBeenCalled();
        await expect(tm.getFreshAccessToken()).resolves.toBeUndefined();
        await expect(tm.refreshToken()).resolves.toBeUndefined();
        expect(adapter).not.toHaveBeenCalled();
        expect(tm.getAccessToken()).toBe("");

        tm.setRefreshHandler(async () => ({ token: "shell", expiresIn: 60 }));
        await expect(tm.getFreshAccessToken()).resolves.toBe("shell");
        expect(adapter).not.toHaveBeenCalled();
    });

    it("makes no initial refresh on /install", async () => {
        const { adapter } = await load("/install", config => respond(config, 200, { token: "cookie" }));

        expect(adapter).not.toHaveBeenCalled();
    });

    it("sends the current token as Bearer", async () => {
        const { tm, adapter } = await load("/install", config => respond(config, 200));
        tm.setAccessToken("abc", 60);

        await axios.get("/api/things");

        expect(adapter.mock.calls[0][0].headers.Authorization).toBe("Bearer abc");
    });
});
