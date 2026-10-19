import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IMobileConnectionTarget } from "herp-types/mobile";
import {
    HttpError,
    OfflineError,
    SessionEndedError,
    buildDeviceName,
    classifySessionError,
    createSessionClient,
    isTransientError,
    parseUserInfo,
    tokenLifetimeSeconds,
    type FetchFn,
    type ISessionClient,
    type SessionEndReason,
} from "./sessionClient";
import { SESSION_STORE_KEY, createSessionStore, endpointsFromApiBase, parseStoredSession, type ISecureKeyValue, type IStoredSession } from "./sessionStore";

/**
 * @file Tests of sessionClient with a fake fetch and an in-memory store: token lifetime, device names,
 * store round-trip and endpoints, restore, single-flight refresh, apiFetch, logout, pairing,
 * health probe, user info parsing and tenant switching.
 */

// ── Fakes ──────────────────────────────────────────────────────────────

function base64Url(text: string): string {
    return Buffer.from(text, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** An unsigned JWT-shaped token; only `iat`/`exp` matter to the client. */
function jwt(iat: number, exp: number, extra: Record<string, unknown> = {}): string {
    return `${base64Url(JSON.stringify({ alg: "HS256" }))}.${base64Url(JSON.stringify({ iat, exp, ...extra }))}.sig`;
}

class MemoryKeyValue implements ISecureKeyValue {
    readonly items = new Map<string, string>();
    async getItemAsync(key: string) {
        return this.items.get(key) ?? null;
    }
    async setItemAsync(key: string, value: string) {
        this.items.set(key, value);
    }
    async deleteItemAsync(key: string) {
        this.items.delete(key);
    }
}

interface IRecordedCall {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
    credentials: RequestCredentials | undefined;
}

type Handler = (call: IRecordedCall, signal: AbortSignal | undefined) => Promise<Response> | Response;

function json(status: number, body?: unknown): Response {
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function deferred<T>() {
    let resolve: (value: T) => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

/** Rejects like fetch does when its signal aborts; never resolves otherwise. */
function hang(signal: AbortSignal | undefined): Promise<Response> {
    return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
}

function fakeFetch(routes: Record<string, Handler>) {
    const calls: IRecordedCall[] = [];
    const fetchFn: FetchFn = async (url, init) => {
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[key] = value;
        const call: IRecordedCall = {
            url,
            method: init.method ?? "GET",
            headers,
            body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
            credentials: init.credentials,
        };
        calls.push(call);
        const path = new URL(url).pathname;
        const handler = routes[`${call.method} ${path}`];
        if (!handler) return json(404, { error: "no route" });
        return handler(call, init.signal ?? undefined);
    };
    return { fetchFn, calls, count: (key: string) => calls.filter((call) => `${call.method} ${new URL(call.url).pathname}` === key).length };
}

const API = "https://herp.his/api";

const STORED: IStoredSession = {
    v: 1,
    name: "herp HIS",
    apiBase: API,
    ssid: "HIS-WLAN",
    deviceName: "Pixel 8 · 15 Oct",
    refreshToken: "refresh-1",
    refreshExpiresAt: "2027-01-13T00:00:00.000Z",
    tenant: "Tenant.0001",
    installTime: 1_700_000_000_000,
};

async function setup(routes: Record<string, Handler>, options: { stored?: IStoredSession; startAt?: number; timeouts?: Record<string, number> } = {}) {
    const kv = new MemoryKeyValue();
    if (options.stored !== undefined) kv.items.set(SESSION_STORE_KEY, JSON.stringify(options.stored));
    const store = createSessionStore(kv);
    const clock = { now: options.startAt ?? 1_000_000 };
    const fake = fakeFetch(routes);
    const client = createSessionClient({
        fetch: fake.fetchFn,
        store,
        now: () => clock.now,
        timeouts: { probeIntervalMs: 5, pairProbeDeadlineMs: 50, ...options.timeouts },
    });
    const ended: SessionEndReason[] = [];
    client.onSessionEnded((reason) => ended.push(reason));
    if (options.stored) await client.restore(options.stored.installTime);
    return { kv, store, clock, client, ended, ...fake };
}

function refreshWith(token: string): Handler {
    return () => json(200, { token });
}

// ── Tests ──────────────────────────────────────────────────────────────

describe("tokenLifetimeSeconds", () => {
    it("reads exp − iat", () => {
        assert.equal(tokenLifetimeSeconds(jwt(1000, 1180)), 180);
        assert.equal(tokenLifetimeSeconds(jwt(1000, 1180, { name: "Jürgen ✓" })), 180);
    });
    it("refuses unreadable tokens", () => {
        assert.equal(tokenLifetimeSeconds("abc"), undefined);
        assert.equal(tokenLifetimeSeconds("a.!!.c"), undefined);
        assert.equal(tokenLifetimeSeconds(jwt(1000, 1000)), undefined);
        assert.equal(tokenLifetimeSeconds(`x.${base64Url("[1]")}.y`), undefined);
    });
});

describe("buildDeviceName", () => {
    const date = new Date(2026, 9, 15);
    it("prefers the user-set name on Android", () => {
        assert.equal(buildDeviceName({ platform: "android", deviceName: "Jo's Pixel", modelName: "Pixel 8", date }), "Jo's Pixel · 15 Oct");
        assert.equal(buildDeviceName({ platform: "android", deviceName: null, modelName: "Pixel 8", date }), "Pixel 8 · 15 Oct");
    });
    it("uses the model on iOS", () => {
        assert.equal(buildDeviceName({ platform: "ios", deviceName: "iPhone", modelName: "iPhone 15 Pro", date }), "iPhone 15 Pro · 15 Oct");
    });
    it("falls back and stays within 80 characters", () => {
        assert.equal(buildDeviceName({ platform: "ios", modelName: null, fallback: "iOS 26.1", date }), "iOS 26.1 · 15 Oct");
        assert.equal(buildDeviceName({ platform: "ios", date }), "Phone · 15 Oct");
        const long = buildDeviceName({ platform: "android", deviceName: "x".repeat(200), date });
        assert.equal(Array.from(long).length, 80);
        assert.ok(long.endsWith(" · 15 Oct"));
        assert.equal(buildDeviceName({ platform: "android", deviceName: "‮evil\u0007 name", date }), "evil name · 15 Oct");
    });
});

describe("session store", () => {
    it("round-trips and drops unknown fields", async () => {
        const kv = new MemoryKeyValue();
        const store = createSessionStore(kv);
        await store.save(STORED);
        assert.deepEqual(await store.load(), STORED);
        assert.equal(parseStoredSession(JSON.stringify({ ...STORED, extra: 1 }))?.["extra" as keyof IStoredSession], undefined);
    });
    it("deletes a corrupt entry", async () => {
        const kv = new MemoryKeyValue();
        kv.items.set(SESSION_STORE_KEY, "{broken");
        assert.equal(await createSessionStore(kv).load(), undefined);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
    });
    it("derives endpoints only from a canonical API base", () => {
        assert.deepEqual(endpointsFromApiBase(API), { apiBase: API, origin: "https://herp.his", pageUrl: "https://herp.his/mobile.html" });
        assert.equal(endpointsFromApiBase("http://192.168.0.5:5050/api"), undefined);
        assert.ok(endpointsFromApiBase("http://192.168.0.5:5050/api", { allowHttp: true }));
        for (const bad of ["https://herp.his/api/", "https://u@herp.his/api", "https://herp.his/api?x", "https://herp.his/other", "https://HERP.his/api", "nope"]) {
            assert.equal(endpointsFromApiBase(bad), undefined, bad);
        }
    });
});

describe("restore", () => {
    it("wipes a session from another installation (iOS reinstall)", async () => {
        const { client, kv } = await setup({});
        kv.items.set(SESSION_STORE_KEY, JSON.stringify(STORED));
        assert.equal(await client.restore(STORED.installTime! + 1), undefined);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
    });
    it("keeps it when the install time matches or is unknown", async () => {
        const { client, kv } = await setup({});
        kv.items.set(SESSION_STORE_KEY, JSON.stringify(STORED));
        assert.deepEqual(await client.restore(undefined), STORED);
        assert.equal(client.getEndpoints()?.pageUrl, "https://herp.his/mobile.html");
    });
    it("wipes an http session in a release build", async () => {
        const { client, kv } = await setup({});
        kv.items.set(SESSION_STORE_KEY, JSON.stringify({ ...STORED, apiBase: "http://herp.his/api" }));
        assert.equal(await client.restore(STORED.installTime), undefined);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
    });
});

describe("access token", () => {
    it("takes the lifetime from exp − iat, measured from receipt", async () => {
        const token = jwt(5_000, 5_180);
        const { client, clock, count } = await setup({ "POST /api/users/refresh": refreshWith(token) }, { stored: STORED });
        const first = await client.getAccessToken();
        assert.equal(first.token, token);
        assert.equal(first.expiresIn, 180);
        assert.equal(first.expiresAt, clock.now + 180_000);

        clock.now += 149_000;
        assert.equal((await client.getAccessToken()).expiresIn, 31);
        assert.equal(count("POST /api/users/refresh"), 1);

        clock.now += 2_000;
        await client.getAccessToken();
        assert.equal(count("POST /api/users/refresh"), 2);
    });

    it("refreshes single-flight", async () => {
        const gate = deferred<Response>();
        const { client, count, calls } = await setup({ "POST /api/users/refresh": () => gate.promise }, { stored: STORED });
        const all = Promise.all([client.getAccessToken(), client.getAccessToken(), client.refreshAccessToken()]);
        gate.resolve(json(200, { token: jwt(0, 180) }));
        const grants = await all;
        assert.equal(count("POST /api/users/refresh"), 1);
        assert.ok(grants.every((grant) => grant.token === grants[0]!.token));
        assert.deepEqual(calls[0]!.body, { refreshToken: "refresh-1" });
        assert.equal(calls[0]!.credentials, "omit");
    });

    it("a refresh 401 ends the session and wipes the store", async () => {
        const { client, kv, ended } = await setup({ "POST /api/users/refresh": () => json(401, { error: "no valid refresh token" }) }, { stored: STORED });
        await assert.rejects(client.getAccessToken(), SessionEndedError);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
        assert.equal(client.getSession(), undefined);
        assert.deepEqual(ended, ["refreshRejected"]);
        await assert.rejects(client.getAccessToken(), SessionEndedError);
    });

    for (const [label, handler, status] of [
        ["a network error", () => Promise.reject(new TypeError("Network request failed")), undefined],
        ["503 (session check unavailable)", () => json(503, { error: "session check unavailable" }), 503],
        ["500", () => json(500), 500],
        ["429", () => json(429), 429],
    ] as Array<[string, Handler, number | undefined]>) {
        it(`${label} is Offline and keeps the session`, async () => {
            const { client, kv, ended } = await setup({ "POST /api/users/refresh": handler }, { stored: STORED });
            const error = await client.getAccessToken().then(() => undefined, (e: unknown) => e);
            assert.ok(error instanceof OfflineError);
            assert.equal(error.status, status);
            assert.equal(classifySessionError(error), "offline");
            assert.ok(kv.items.has(SESSION_STORE_KEY));
            assert.deepEqual(client.getSession(), STORED);
            assert.deepEqual(ended, []);
        });
    }

    it("a refresh that times out is Offline", async () => {
        const { client } = await setup({ "POST /api/users/refresh": (_call, signal) => hang(signal) }, { stored: STORED, timeouts: { requestMs: 20 } });
        await assert.rejects(client.getAccessToken(), OfflineError);
    });

    it("drops a refresh result that arrives after logout", async () => {
        const gate = deferred<Response>();
        const { client, kv, ended } = await setup({
            "POST /api/users/refresh": () => gate.promise,
            "POST /api/users/logout": () => json(200, {}),
        }, { stored: STORED });
        const pending = client.getAccessToken();
        await client.logout();
        gate.resolve(json(200, { token: jwt(0, 180) }));
        await assert.rejects(pending, SessionEndedError);
        assert.equal(client.getSession(), undefined);
        await assert.rejects(client.getAccessToken(), SessionEndedError);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
        assert.deepEqual(ended, []);
    });

    it("a late refresh 401 after logout does not end a newer session", async () => {
        const gate = deferred<Response>();
        const { client, kv, ended } = await setup({
            "POST /api/users/refresh": () => gate.promise,
            "POST /api/users/logout": () => json(200, {}),
        }, { stored: STORED });
        const pending = client.getAccessToken();
        await client.logout();
        kv.items.set(SESSION_STORE_KEY, JSON.stringify({ ...STORED, refreshToken: "refresh-2" }));
        await client.restore(STORED.installTime);
        gate.resolve(json(401, {}));
        await assert.rejects(pending, SessionEndedError);
        assert.equal(client.getSession()?.refreshToken, "refresh-2");
        assert.ok(kv.items.has(SESSION_STORE_KEY));
        assert.deepEqual(ended, []);
    });
});

describe("apiFetch", () => {
    it("sends Bearer and x-tenant without cookies", async () => {
        const token = jwt(0, 180);
        const { client, calls } = await setup({
            "POST /api/users/refresh": refreshWith(token),
            "GET /api/workflows/mobile-triggers": () => json(200, { data: [], length: 0 }),
        }, { stored: STORED });
        const response = await client.apiFetch("/workflows/mobile-triggers");
        assert.equal(response.status, 200);
        const call = calls.find((c) => c.url === `${API}/workflows/mobile-triggers`)!;
        assert.equal(call.headers.Authorization, `Bearer ${token}`);
        assert.equal(call.headers["x-tenant"], "Tenant.0001");
        assert.equal(call.credentials, "omit");
    });

    it("omits x-tenant without a tenant and JSON-encodes the body", async () => {
        const { client, calls } = await setup({
            "POST /api/users/refresh": refreshWith(jwt(0, 180)),
            "POST /api/workflows/Workflow.1/trigger": () => json(200, { jobId: "j1", dropped: false }),
        }, { stored: { ...STORED, tenant: undefined } });
        const result = await client.apiJson<{ jobId: string }>("/workflows/Workflow.1/trigger", { method: "POST", body: { source: "mobile" } });
        assert.equal(result.jobId, "j1");
        const call = calls.at(-1)!;
        assert.equal(call.headers["x-tenant"], undefined);
        assert.equal(call.headers["Content-Type"], "application/json");
        assert.deepEqual(call.body, { source: "mobile" });
    });

    it("refreshes once and retries once on a 401; a second 401 is a normal answer", async () => {
        let apiCalls = 0;
        const { client, count, calls } = await setup({
            "POST /api/users/refresh": () => json(200, { token: jwt(count("POST /api/users/refresh"), 180 + count("POST /api/users/refresh")) }),
            "GET /api/users/info": () => {
                apiCalls += 1;
                return json(401, { error: "unauthorized" });
            },
        }, { stored: STORED });
        const response = await client.apiFetch("/users/info");
        assert.equal(response.status, 401);
        assert.equal(apiCalls, 2);
        assert.equal(count("POST /api/users/refresh"), 2);
        const infoCalls = calls.filter((c) => c.url.endsWith("/users/info"));
        assert.notEqual(infoCalls[0]!.headers.Authorization, infoCalls[1]!.headers.Authorization);
        const error = await client.apiJson("/users/info").then(() => undefined, (e: unknown) => e);
        assert.ok(error instanceof HttpError);
        assert.equal(error.status, 401);
    });

    it("succeeds on the retry after a refresh", async () => {
        let apiCalls = 0;
        const { client } = await setup({
            "POST /api/users/refresh": () => json(200, { token: jwt(apiCalls, 180 + apiCalls) }),
            "GET /api/users/info": () => (++apiCalls === 1 ? json(401, {}) : json(200, { user: { _hid: "User.1", username: "jo", realName: "Jo", roles: ["Role.1"] } })),
        }, { stored: STORED });
        assert.deepEqual(await client.loadUserInfo(), { hid: "User.1", username: "jo", realName: "Jo" });
    });

    it("network errors are Offline; a 500 is an HttpError with the server message", async () => {
        const { client } = await setup({
            "POST /api/users/refresh": refreshWith(jwt(0, 180)),
            "GET /api/users/info": () => Promise.reject(new TypeError("Network request failed")),
            "POST /api/workflows/Workflow.1/trigger": () => json(500, { message: "Workflow is disabled" }),
        }, { stored: STORED });
        await assert.rejects(client.apiFetch("/users/info"), OfflineError);
        const error = await client.apiJson("/workflows/Workflow.1/trigger", { method: "POST" }).then(() => undefined, (e: unknown) => e);
        assert.ok(error instanceof HttpError);
        assert.equal(error.message, "Workflow is disabled");
        assert.ok(isTransientError(error));
    });

    it("refuses paths that could leave the API base", async () => {
        const { client } = await setup({ "POST /api/users/refresh": refreshWith(jwt(0, 180)) }, { stored: STORED });
        await assert.rejects(client.apiFetch("https://evil.example/x"));
        await assert.rejects(client.apiFetch("//evil.example/x"));
    });

    it("without a session it is SessionEnded", async () => {
        const { client } = await setup({});
        await assert.rejects(client.apiFetch("/users/info"), SessionEndedError);
    });
});

describe("logout", () => {
    it("posts the refresh token and wipes", async () => {
        const { client, kv, calls } = await setup({ "POST /api/users/logout": () => json(200, {}) }, { stored: STORED });
        await client.logout();
        assert.deepEqual(calls.at(-1)!.body, { refreshToken: "refresh-1" });
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
        assert.equal(client.getSession(), undefined);
    });

    it("wipes even when offline or timing out", async () => {
        const offline = await setup({ "POST /api/users/logout": () => Promise.reject(new TypeError("offline")) }, { stored: STORED });
        await offline.client.logout();
        assert.equal(offline.kv.items.has(SESSION_STORE_KEY), false);

        const slow = await setup({ "POST /api/users/logout": (_c, signal) => hang(signal) }, { stored: STORED, timeouts: { logoutMs: 20 } });
        await slow.client.logout();
        assert.equal(slow.kv.items.has(SESSION_STORE_KEY), false);
        assert.equal(slow.client.getSession(), undefined);
    });
});

describe("pair", () => {
    const target: IMobileConnectionTarget = {
        v: 1,
        name: "herp HIS",
        ssid: "HIS-WLAN",
        token: "A".repeat(43),
        apiBase: API,
        origin: "https://herp.his",
        pageUrl: "https://herp.his/mobile.html",
    };
    const health: Handler = () => json(200, { status: "ok", uptime: 1 });

    it("does not spend the token while the server is unreachable", async () => {
        const { client, count } = await setup({
            "GET /api/health": () => Promise.reject(new TypeError("offline")),
            "POST /api/users/pair": () => json(200, {}),
        });
        assert.deepEqual(await client.pair(target, { deviceName: "Pixel" }), { kind: "unreachable" });
        assert.ok(count("GET /api/health") >= 2);
        assert.equal(count("POST /api/users/pair"), 0);
    });

    it("an answer that is not herp's health counts as unreachable", async () => {
        const { client } = await setup({ "GET /api/health": () => new Response("<html>portal</html>", { status: 200 }) });
        assert.equal((await client.pair(target, { deviceName: "Pixel" })).kind, "unreachable");
    });

    it("waits through a slow first probe", async () => {
        let probes = 0;
        const { client } = await setup({
            "GET /api/health": () => (++probes < 3 ? Promise.reject(new TypeError("prompt open")) : health({} as IRecordedCall, undefined)),
            "POST /api/users/pair": () => json(200, { token: jwt(0, 180), refreshToken: "r", refreshExpiresAt: "2027-01-01T00:00:00.000Z" }),
            "GET /api/users/info": () => json(200, { user: { username: "jo" } }),
        });
        assert.equal((await client.pair(target, { deviceName: "Pixel" })).kind, "paired");
        assert.equal(probes, 3);
    });

    it("a 401 is a rejected code", async () => {
        const { client, kv } = await setup({ "GET /api/health": health, "POST /api/users/pair": () => json(401, { reason: "used", readableOnUi: false }) });
        assert.deepEqual(await client.pair(target, { deviceName: "Pixel" }), { kind: "rejected", reason: "used" });
        assert.equal(kv.items.size, 0);
    });

    it("pairs, persists, then loads the user", async () => {
        const token = jwt(0, 180);
        const { client, calls, kv } = await setup({
            "GET /api/health": health,
            "POST /api/users/pair": () => json(200, { token, refreshToken: "refresh-new", refreshExpiresAt: "2027-01-13T00:00:00.000Z", tenant: "Tenant.0002" }),
            "GET /api/users/info": () => json(200, { user: { _hid: "User.1", username: "jo", email: "jo@example.com" } }),
        });
        const outcome = await client.pair(target, { deviceName: "  Pixel\u0000 8 ", installTime: 42 });
        assert.equal(outcome.kind, "paired");
        if (outcome.kind !== "paired") return;
        assert.deepEqual(outcome.user, { hid: "User.1", username: "jo", email: "jo@example.com" });
        assert.deepEqual(outcome.session, {
            v: 1,
            name: "herp HIS",
            apiBase: API,
            ssid: "HIS-WLAN",
            deviceName: "Pixel 8",
            refreshToken: "refresh-new",
            refreshExpiresAt: "2027-01-13T00:00:00.000Z",
            tenant: "Tenant.0002",
            installTime: 42,
        });
        assert.deepEqual(parseStoredSession(kv.items.get(SESSION_STORE_KEY)), outcome.session);
        const pairCall = calls.find((c) => c.url.endsWith("/users/pair"))!;
        assert.deepEqual(pairCall.body, { token: target.token, deviceName: "Pixel 8" });
        assert.equal(pairCall.headers.Authorization, undefined);
        const infoCall = calls.find((c) => c.url.endsWith("/users/info"))!;
        assert.equal(infoCall.headers.Authorization, `Bearer ${token}`);
        assert.equal(infoCall.headers["x-tenant"], "Tenant.0002");
        // The pair's access token is used; no refresh yet.
        assert.equal(calls.filter((c) => c.url.endsWith("/users/refresh")).length, 0);
    });

    it("keeps the pairing when /users/info fails", async () => {
        const { client } = await setup({
            "GET /api/health": health,
            "POST /api/users/pair": () => json(200, { token: jwt(0, 180), refreshToken: "r", refreshExpiresAt: "2027-01-13T00:00:00.000Z" }),
            "GET /api/users/info": () => json(503, {}),
        });
        const outcome = await client.pair(target, { deviceName: "Pixel" });
        assert.equal(outcome.kind, "paired");
        assert.equal(outcome.kind === "paired" ? outcome.user : "x", undefined);
        assert.ok(client.getSession());
    });

    it("a pair timeout is offline; other answers fail with their message", async () => {
        const slow = await setup({ "GET /api/health": health, "POST /api/users/pair": (_c, signal) => hang(signal) }, { timeouts: { pairMs: 20 } });
        assert.deepEqual(await slow.client.pair(target, { deviceName: "Pixel" }), { kind: "offline" });

        const broken = await setup({ "GET /api/health": health, "POST /api/users/pair": () => json(500, { error: "boom" }) });
        assert.deepEqual(await broken.client.pair(target, { deviceName: "Pixel" }), { kind: "failed", status: 500, message: "boom" });
    });

    it("refuses an http target in a release build without any request", async () => {
        const { client, calls } = await setup({ "GET /api/health": health });
        const outcome = await client.pair({ ...target, apiBase: "http://herp.his/api", origin: "http://herp.his", pageUrl: "http://herp.his/mobile.html" }, { deviceName: "Pixel" });
        assert.equal(outcome.kind, "failed");
        assert.equal(calls.length, 0);
    });
});

describe("checkReachable", () => {
    it("probes the current server", async () => {
        let up = true;
        const { client } = await setup({ "GET /api/health": () => (up ? json(200, { status: "ok" }) : json(502)) }, { stored: STORED });
        assert.equal(await client.checkReachable(), true);
        up = false;
        assert.equal(await client.checkReachable(), false);
        const none: ISessionClient = (await setup({})).client;
        assert.equal(await none.checkReachable(), false);
    });
});

const AVATAR = "Content__system__assets.0123456789abcdef01234567";

describe("parseUserInfo", () => {
    it("reads the avatar as a hid string or a populated record", () => {
        assert.equal(parseUserInfo({ user: { _hid: "User.1", username: "ada", avatar: AVATAR } }).avatar, AVATAR);
        assert.equal(parseUserInfo({ user: { username: "ada", avatar: { _hid: AVATAR, filename: "me.jpg" } } }).avatar, AVATAR);
    });

    it("drops an avatar that is no asset hid", () => {
        assert.equal(parseUserInfo({ user: { username: "ada", avatar: "data:image/png;base64,AAAA" } }).avatar, undefined);
        assert.equal(parseUserInfo({ user: { username: "ada" } }).avatar, undefined);
        assert.deepEqual(parseUserInfo(undefined), {});
    });
});

describe("tenant", () => {
    const triggers = (): Response => json(200, { data: [], length: 0 });

    it("switches: persisted, sent as x-tenant on later requests, restored after a restart", async () => {
        const { client, calls, kv, store } = await setup({
            "POST /api/users/refresh": refreshWith(jwt(0, 180)),
            "GET /api/workflows/mobile-triggers": triggers,
        }, { stored: STORED });
        const next = await client.setTenant("Tenant.0002");
        assert.equal(next.tenant, "Tenant.0002");
        assert.equal(next.refreshToken, STORED.refreshToken);
        assert.equal(client.getSession()?.tenant, "Tenant.0002");
        assert.equal(parseStoredSession(kv.items.get(SESSION_STORE_KEY))?.tenant, "Tenant.0002");

        await client.apiFetch("/workflows/mobile-triggers");
        assert.equal(calls.at(-1)!.headers["x-tenant"], "Tenant.0002");

        const restarted = createSessionClient({ fetch: async () => json(404), store });
        assert.equal((await restarted.restore(STORED.installTime))?.tenant, "Tenant.0002");
    });

    it("clears the tenant: no x-tenant, nothing stored", async () => {
        const { client, calls, kv } = await setup({
            "POST /api/users/refresh": refreshWith(jwt(0, 180)),
            "GET /api/workflows/mobile-triggers": triggers,
        }, { stored: STORED });
        const next = await client.setTenant(undefined);
        assert.equal("tenant" in next, false);
        assert.equal(parseStoredSession(kv.items.get(SESSION_STORE_KEY))?.tenant, undefined);
        await client.apiFetch("/workflows/mobile-triggers");
        assert.equal(calls.at(-1)!.headers["x-tenant"], undefined);
    });

    it("keeps the old tenant when the store write fails, and refuses junk", async () => {
        const { client, kv } = await setup({}, { stored: STORED });
        kv.setItemAsync = async () => {
            throw new Error("keychain locked");
        };
        await assert.rejects(client.setTenant("Tenant.0002"), /keychain locked/);
        assert.equal(client.getSession()?.tenant, "Tenant.0001");
        await assert.rejects(client.setTenant(""), /Invalid tenant/);
        await assert.rejects(client.setTenant(" Tenant.0002"), /Invalid tenant/);
    });

    it("ends with SessionEndedError without a session, and a logout during the write wins", async () => {
        const none = await setup({});
        await assert.rejects(none.client.setTenant("Tenant.0002"), SessionEndedError);

        const { client, kv } = await setup({ "POST /api/users/logout": () => json(204) }, { stored: STORED });
        const gate = deferred<void>();
        const save = kv.setItemAsync.bind(kv);
        kv.setItemAsync = async (key, value) => {
            await gate.promise;
            await save(key, value);
        };
        const switching = client.setTenant("Tenant.0002");
        await client.logout();
        gate.resolve();
        await assert.rejects(switching, SessionEndedError);
        assert.equal(kv.items.has(SESSION_STORE_KEY), false);
        assert.equal(client.getSession(), undefined);
    });

    it("serialises writes: the last switch is the one stored", async () => {
        const { client, kv } = await setup({}, { stored: STORED });
        const first = client.setTenant("Tenant.0002");
        const second = client.setTenant("Tenant.0003");
        await Promise.all([first, second]);
        assert.equal(client.getSession()?.tenant, "Tenant.0003");
        assert.equal(parseStoredSession(kv.items.get(SESSION_STORE_KEY))?.tenant, "Tenant.0003");
    });

    it("lets a request override or omit the tenant", async () => {
        const { client, calls } = await setup({
            "POST /api/users/refresh": refreshWith(jwt(0, 180)),
            [`GET /api/assets/${AVATAR}/preview`]: () => new Response("png", { status: 200 }),
        }, { stored: STORED });
        await client.apiFetch(`/assets/${AVATAR}/preview`, { tenant: null, headers: { "x-tenant": "Tenant.sneaky" } });
        assert.equal(calls.at(-1)!.headers["x-tenant"], undefined);
        await client.apiFetch(`/assets/${AVATAR}/preview`, { tenant: "Tenant.0009" });
        assert.equal(calls.at(-1)!.headers["x-tenant"], "Tenant.0009");
        await client.apiFetch(`/assets/${AVATAR}/preview`);
        assert.equal(calls.at(-1)!.headers["x-tenant"], "Tenant.0001");
    });
});
