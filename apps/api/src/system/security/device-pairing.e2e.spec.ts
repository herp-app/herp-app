import { jest } from "@jest/globals";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IPairingStatus, IPairingTokenResponse, IPairResponse } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IApiKeyPair, Method } from "../../../test/restHarness.js";
import Crypto from "crypto";
import jwt from "jsonwebtoken";
import nconf from "nconf";
import TestSetup from "../../../test/TestSetup.js";
import {
    buildRestApp,
    createApiKey,
    hidOf,
    installViaRest,
    signedInject,
    storedList,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import AppService from "../apps/AppService.js";
import * as Configs from "../../serverconfig/index.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import userDevicesLoggedInSystemConfiguration from "../user/UserDevicesLoggedInSystemConfigurations.js";
import UserService from "../user/UserService.js";
import HerpId from "../utils/idProvider/IdProvider.js";

/**
 * @file End-to-end tests of phone pairing over REST: minting refusals (no session, api keys, paired
 * sessions, wrong password), one-time token use incl. concurrent pairs, body-based refresh and
 * logout with 503 on transient errors, the media cookie (also for an app's ui), the Bearer embedded
 * token, and revocation after a device logout or a user deletion.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const DAY_SECONDS = 24 * 60 * 60;

/** A user who can sign in with a password, as the browser does, and also holds an api key. */
interface IPasswordAccount {
    hid: string;
    email: string;
    password: string;
    key: IApiKeyPair;
}

/** A browser session as POST /api/users/login hands it out. */
interface ISession {
    token: string;
    refreshToken: string;
}

/**
 * Pairing a phone (mobile app step 1).
 *
 * A signed-in browser re-enters the password and mints a one-time pairing token for the QR code;
 * the phone exchanges it at the public POST /api/users/pair for a device session of its own, then
 * keeps its refresh token itself and spends it in request bodies (refresh, logout). Covered here
 * over the real REST stack: who may mint, the one-time exchange, body and cookie refresh and
 * logout side by side, and revocation through Devices or by deleting the user.
 *
 * e2e against an in-memory Mongo with the real auth plugins and the real permission system.
 */
describe("Pairing a phone", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    let adminKey: IApiKeyPair;
    let adminHid: string;
    let userRoleHid: string;
    let defaultTenant: string;

    const post = (url: string, payload?: Record<string, unknown>, headers: Record<string, string> = {}, cookies?: Record<string, string>): Promise<LightMyRequestResponse> =>
        app.inject({ method: "POST", url, payload, headers, cookies });

    const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

    const withToken = (method: Method, url: string, token: string, payload?: Record<string, unknown>, headers: Record<string, string> = {}): Promise<LightMyRequestResponse> =>
        app.inject({ method, url, payload, headers: { ...headers, ...bearer(token) } });

    /** A user on the installation's default "User" role with a password the spec knows. */
    async function createPasswordAccount(name: string): Promise<IPasswordAccount> {
        const hid = new HerpId("Content__system__users").toString();
        const email = `${name}@example.test`;
        const password = Crypto.randomBytes(18).toString("base64url");
        await UserService.getInstance().createUser({
            _hid: hid,
            username: name,
            realName: name,
            email,
            password,
            language: "en",
            roles: [userRoleHid],
            userType: ["human"],
        }, { creatorUserId: adminHid });
        return { hid, email, password, key: await createApiKey(hid, name) };
    }

    /** A browser sign-in: POST /api/users/login with the password, remembered. */
    async function login(account: IPasswordAccount): Promise<ISession> {
        const response = await post("/api/users/login", { email: account.email, password: account.password, remember: true, deviceName: "Browser" });
        expect(response.statusCode).toBe(200);
        return response.json<ISession>();
    }

    /** Mints a pairing token from a browser session. */
    async function mint(account: IPasswordAccount, session: ISession, headers: Record<string, string> = {}): Promise<IPairingTokenResponse> {
        const response = await withToken("POST", "/api/users/pairing-token", session.token, { password: account.password }, headers);
        expect(response.statusCode).toBe(200);
        return response.json<IPairingTokenResponse>();
    }

    /** A phone exchanging a pairing token. */
    function pair(token: string, deviceName: string): Promise<LightMyRequestResponse> {
        return post("/api/users/pair", { token, deviceName });
    }

    /** Mints and pairs in one go: a phone with its own device session. */
    async function pairedPhone(account: IPasswordAccount, deviceName: string): Promise<IPairResponse> {
        const minted = await mint(account, await login(account));
        const paired = await pair(minted.token, deviceName);
        expect(paired.statusCode).toBe(200);
        return paired.json<IPairResponse>();
    }

    /** The account's device sessions as stored. */
    async function devicesOf(account: IPasswordAccount): Promise<Array<IValues>> {
        return (await storedList("userDevicesLoggedIn")).filter((row) => hidOf(row.createdBy) === account.hid);
    }

    /** The account's device session called `name`, or undefined. */
    async function deviceNamed(account: IPasswordAccount, name: string): Promise<IValues | undefined> {
        return (await devicesOf(account)).find((row) => row.device === name);
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        app = await buildRestApp();

        const installation = await installViaRest(app);
        adminKey = installation.admin.key;
        adminHid = installation.admin.hid;
        userRoleHid = installation.userRoleHid;
        defaultTenant = hidOf((await storedList("tenants"))[0]?._hid);
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    describe("minting a pairing token", () => {
        let alice: IPasswordAccount;

        beforeAll(async () => {
            alice = await createPasswordAccount("alice");
        });

        it("is refused without authentication: the public /pair route does not open /pairing-token", async () => {
            expect((await post("/api/users/pairing-token", { password: "whatever" })).statusCode).toBe(401);
            expect((await app.inject({ method: "GET", url: "/api/users/pairing-token" })).statusCode).toBe(401);
            expect((await app.inject({ method: "DELETE", url: "/api/users/pairing-token" })).statusCode).toBe(401);
        });

        it("is refused for an api key, even with the right password", async () => {
            const response = await signedInject(app, alice.key, "POST", "/api/users/pairing-token", { password: alice.password });
            expect(response.statusCode).toBe(403);
            expect(response.json()).toEqual({ reason: "credential", readableOnUi: false });
        });

        it("is not granted for an api key sent as a Bearer header", async () => {
            const response = await withToken("POST", "/api/users/pairing-token", `${alice.key.keyId}.${alice.key.secret}`, { password: alice.password });
            expect(response.statusCode).not.toBe(200);
            expect(response.json<Partial<IPairingTokenResponse>>().token).toBeUndefined();
        });

        it("is refused for a wrong password", async () => {
            const session = await login(alice);
            const response = await withToken("POST", "/api/users/pairing-token", session.token, { password: `${alice.password}-wrong` });
            expect(response.statusCode).toBe(403);
            expect(response.json()).toEqual({ reason: "password", readableOnUi: false });
            expect(response.headers["cache-control"]).toBe("no-store");
        });

        it("is refused for a paired phone, also after it refreshed its access token", async () => {
            const phone = await pairedPhone(alice, "Alice's phone");

            const direct = await withToken("POST", "/api/users/pairing-token", phone.token, { password: alice.password });
            expect(direct.statusCode).toBe(403);
            expect(direct.json()).toEqual({ reason: "credential", readableOnUi: false });

            const refreshed = await post("/api/users/refresh", { refreshToken: phone.refreshToken });
            expect(refreshed.statusCode).toBe(200);
            const viaRefresh = await withToken("POST", "/api/users/pairing-token", refreshed.json<{ token: string }>().token, { password: alice.password });
            expect(viaRefresh.statusCode).toBe(403);
            expect(viaRefresh.json()).toEqual({ reason: "credential", readableOnUi: false });
        });

        it("succeeds for a browser session with the password, without leaking server-only settings", async () => {
            const previous: unknown = nconf.get("app:mobile");
            nconf.set("app:mobile", { name: "herp", ssid: "office", localUrl: "https://herp.test/api", sessionDays: 30 });
            try {
                const session = await login(alice);
                const response = await withToken("POST", "/api/users/pairing-token", session.token, { password: alice.password });
                expect(response.statusCode).toBe(200);
                expect(response.headers["cache-control"]).toBe("no-store");
                const body = response.json<IPairingTokenResponse>();
                expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
                expect(body.expiresIn).toBe(120);
                expect(body.settings).toEqual({ name: "herp", ssid: "office", localUrl: "https://herp.test/api" });
            } finally {
                nconf.set("app:mobile", previous);
            }
        });
    });

    describe("pairing", () => {
        let bob: IPasswordAccount;
        let browser: ISession;
        const tenant = new HerpId("Content__system__tenants").toString();
        let minted: IPairingTokenResponse;
        let phone: IPairResponse;

        beforeAll(async () => {
            bob = await createPasswordAccount("bob");
            browser = await login(bob);
            minted = await mint(bob, browser, { "x-tenant": tenant });
        });

        it("the browser sees the fresh token as pending", async () => {
            const status = await withToken("GET", "/api/users/pairing-token", browser.token);
            expect(status.statusCode).toBe(200);
            expect(status.headers["cache-control"]).toBe("no-store");
            expect(status.json<IPairingStatus>()).toEqual({ status: "pending" });
        });

        it("exchanges the token for a device session of the minting user, in the minting tenant", async () => {
            const response = await pair(minted.token, "  Pixel 9  ");
            expect(response.statusCode).toBe(200);
            expect(response.headers["cache-control"]).toBe("no-store");
            expect(response.headers["set-cookie"]).toBeUndefined();
            phone = response.json<IPairResponse>();
            expect(phone.tenant).toBe(tenant);
            expect(new Date(phone.refreshExpiresAt).getTime()).toBeGreaterThan(Date.now());

            const row = await deviceNamed(bob, "App: Pixel 9");
            expect(row).toBeDefined();
            expect(hidOf(row?.createdBy)).toBe(bob.hid);

            const info = await withToken("GET", "/api/users/info", phone.token);
            expect(info.statusCode).toBe(200);
            expect(hidOf(info.json<{ user: IValues }>().user._hid)).toBe(bob.hid);
        });

        it("a token minted without x-tenant carries the default tenant", async () => {
            const carol = await createPasswordAccount("carol");
            const carolPhone = await pairedPhone(carol, "Carol's phone");
            expect(carolPhone.tenant).toBe(defaultTenant);
        });

        it("the browser sees the token as consumed, with the device name", async () => {
            const status = await withToken("GET", "/api/users/pairing-token", browser.token);
            expect(status.statusCode).toBe(200);
            expect(status.json<IPairingStatus>()).toEqual({ status: "consumed", deviceName: "Pixel 9" });
        });

        it("a used token is refused as used", async () => {
            const response = await pair(minted.token, "Second phone");
            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({ reason: "used", readableOnUi: false });
            expect(await deviceNamed(bob, "App: Second phone")).toBeUndefined();
        });

        it("an unknown token is refused as invalid", async () => {
            const response = await pair(Crypto.randomBytes(32).toString("base64url"), "Stranger");
            expect(response.statusCode).toBe(401);
            expect(response.json()).toEqual({ reason: "invalid", readableOnUi: false });
        });

        it("a cancelled token can no longer be paired", async () => {
            const cancelled = await mint(bob, browser);
            expect((await withToken("DELETE", "/api/users/pairing-token", browser.token)).statusCode).toBe(200);
            expect((await withToken("GET", "/api/users/pairing-token", browser.token)).json<IPairingStatus>()).toEqual({ status: "none" });
            expect((await pair(cancelled.token, "Too late")).statusCode).toBe(401);
        });

        it("of two parallel pairs with one token exactly one succeeds", async () => {
            const raced = await mint(bob, browser);
            const responses = await Promise.all([pair(raced.token, "Racer A"), pair(raced.token, "Racer B")]);
            const codes = responses.map((response) => response.statusCode).sort();
            expect(codes).toEqual([200, 401]);
            const loser = responses.find((response) => response.statusCode === 401);
            expect(loser?.json()).toEqual({ reason: "used", readableOnUi: false });

            const rows = (await devicesOf(bob)).filter((row) => String(row.device).startsWith("App: Racer"));
            expect(rows).toHaveLength(1);
        });

        it("rejects malformed pair requests", async () => {
            const valid = await mint(bob, browser);
            expect((await pair("short", "Phone")).statusCode).toBe(400);
            expect((await pair(valid.token, "   ")).statusCode).toBe(400);
            expect((await pair(valid.token, "x".repeat(81))).statusCode).toBe(400);
            // None of them spent the token.
            expect((await pair(valid.token, "Phone")).statusCode).toBe(200);
        });

        it("a paired session lasts the default 90 days", async () => {
            const before = Date.now();
            const response = await pairedPhone(bob, "Ninety");
            const after = Date.now();

            const claims = jwt.decode(response.refreshToken) as { exp: number; iat: number; src?: string };
            expect(claims.src).toBe("pair");
            expect(claims.exp - claims.iat).toBe(90 * DAY_SECONDS);

            const row = await deviceNamed(bob, "App: Ninety");
            const expires = new Date(String(row?.expires)).getTime();
            expect(expires).toBeGreaterThanOrEqual(before + 90 * DAY_SECONDS * 1000 - 1000);
            expect(expires).toBeLessThanOrEqual(after + 90 * DAY_SECONDS * 1000 + 1000);
            // The stored date keeps whole seconds.
            expect(Math.abs(new Date(response.refreshExpiresAt).getTime() - expires)).toBeLessThan(1000);
        });

        it("app.mobile.sessionDays drives the session length and the device expiry", async () => {
            const previous: unknown = nconf.get("app:mobile");
            nconf.set("app:mobile", { sessionDays: 7 });
            try {
                const before = Date.now();
                const response = await pairedPhone(bob, "Seven");
                const after = Date.now();

                const claims = jwt.decode(response.refreshToken) as { exp: number; iat: number };
                expect(claims.exp - claims.iat).toBe(7 * DAY_SECONDS);

                const row = await deviceNamed(bob, "App: Seven");
                const expires = new Date(String(row?.expires)).getTime();
                expect(expires).toBeGreaterThanOrEqual(before + 7 * DAY_SECONDS * 1000 - 1000);
                expect(expires).toBeLessThanOrEqual(after + 7 * DAY_SECONDS * 1000 + 1000);
                // The stored date keeps whole seconds.
            expect(Math.abs(new Date(response.refreshExpiresAt).getTime() - expires)).toBeLessThan(1000);
            } finally {
                nconf.set("app:mobile", previous);
            }
        });
    });

    describe("refresh and logout", () => {
        let dora: IPasswordAccount;

        beforeAll(async () => {
            dora = await createPasswordAccount("dora");
        });

        it("a refresh token in the body buys a paired access token, without cookies", async () => {
            const phone = await pairedPhone(dora, "Refresher");
            const response = await post("/api/users/refresh", { refreshToken: phone.refreshToken });
            expect(response.statusCode).toBe(200);
            expect(response.headers["cache-control"]).toBe("no-store");
            expect(response.headers["set-cookie"]).toBeUndefined();
            const token = response.json<{ token: string }>().token;
            expect(UserService.getInstance().verifyAccessToken(token).src).toBe("pair");
            expect((await withToken("GET", "/api/users/info", token)).statusCode).toBe(200);
        });

        it("an access token in the body is no refresh token", async () => {
            const phone = await pairedPhone(dora, "Confused");
            const response = await post("/api/users/refresh", { refreshToken: phone.token });
            expect(response.statusCode).toBe(401);
        });

        it("refresh and logout without a body are no 400, and the cookie path keeps working", async () => {
            // No body, no cookie: refused as unauthenticated, never as a malformed request.
            expect((await app.inject({ method: "POST", url: "/api/users/refresh" })).statusCode).toBe(401);
            expect((await app.inject({ method: "POST", url: "/api/users/logout" })).statusCode).toBe(200);

            const session = await login(dora);
            const cookies = { "x-refreshToken": session.refreshToken };

            const bodyless = await app.inject({ method: "POST", url: "/api/users/refresh", cookies });
            expect(bodyless.statusCode).toBe(200);
            expect(bodyless.cookies.map((cookie) => cookie.name)).toContain("x-accessToken");
            expect((await withToken("GET", "/api/users/info", bodyless.json<{ token: string }>().token)).statusCode).toBe(200);

            // The web posts `{}`.
            const emptyBody = await post("/api/users/refresh", {}, {}, cookies);
            expect(emptyBody.statusCode).toBe(200);
            expect(emptyBody.cookies.map((cookie) => cookie.name)).toContain("x-accessToken");

            // A browser token is not a paired one.
            expect(UserService.getInstance().verifyAccessToken(emptyBody.json<{ token: string }>().token).src).toBeUndefined();
        });

        it("a cookie logout without a body clears the cookies and ends the session", async () => {
            const session = await login(dora);
            const devicesBefore = (await devicesOf(dora)).length;

            const response = await app.inject({ method: "POST", url: "/api/users/logout", cookies: { "x-refreshToken": session.refreshToken } });
            expect(response.statusCode).toBe(200);
            const cleared = response.cookies.filter((cookie) => cookie.value === "").map((cookie) => cookie.name).sort();
            expect(cleared).toEqual(["x-accessToken", "x-refreshToken"]);

            // The device row goes after a short delay.
            const deadline = Date.now() + 5000;
            while ((await devicesOf(dora)).length >= devicesBefore && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            expect((await devicesOf(dora)).length).toBe(devicesBefore - 1);
            expect((await post("/api/users/refresh", {}, {}, { "x-refreshToken": session.refreshToken })).statusCode).toBe(401);
        });

        it("a logout with the body token deletes the device row, and the next refresh is refused", async () => {
            const phone = await pairedPhone(dora, "Leaver");
            expect(await deviceNamed(dora, "App: Leaver")).toBeDefined();

            const response = await post("/api/users/logout", { refreshToken: phone.refreshToken });
            expect(response.statusCode).toBe(200);
            expect(await deviceNamed(dora, "App: Leaver")).toBeUndefined();

            expect((await post("/api/users/refresh", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
            // Spent once, the token logs out nothing further.
            expect((await post("/api/users/logout", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
        });
    });

    describe("a session check that fails", () => {
        let gus: IPasswordAccount;

        beforeAll(async () => {
            gus = await createPasswordAccount("gus");
        });

        /**
         * The database fails every read of the device whitelist (and the expired-row cleanup)
         * while `run` lasts — the blip a phone must survive with its 90-day session intact.
         */
        async function withDeviceStoreDown(run: () => Promise<void>): Promise<void> {
            const adapter = MongoAdapter.getInstance();
            const findDocuments = adapter.findDocuments.bind(adapter);
            const devices = "system__userDevicesLoggedIn";
            const find = jest.spyOn(adapter, "findDocuments").mockImplementation((...args: Parameters<MongoAdapter["findDocuments"]>) =>
                args[0] === devices ? Promise.reject(new Error("connection lost")) : findDocuments(...args));
            const purge = jest.spyOn(adapter, "deleteDocumentHard").mockRejectedValue(new Error("connection lost"));
            try {
                await run();
            } finally {
                find.mockRestore();
                purge.mockRestore();
            }
        }

        it("refresh and logout answer 503 no-store, and the session holds once the database is back", async () => {
            const phone = await pairedPhone(gus, "Blip");
            const session = await login(gus);
            const cookies = { "x-refreshToken": session.refreshToken };

            await withDeviceStoreDown(async () => {
                const refreshed = await post("/api/users/refresh", { refreshToken: phone.refreshToken });
                expect(refreshed.statusCode).toBe(503);
                expect(refreshed.headers["cache-control"]).toBe("no-store");

                const cookieRefresh = await post("/api/users/refresh", {}, {}, cookies);
                expect(cookieRefresh.statusCode).toBe(503);
                expect(cookieRefresh.headers["cache-control"]).toBe("no-store");
                expect(cookieRefresh.headers["set-cookie"]).toBeUndefined();

                const loggedOut = await post("/api/users/logout", { refreshToken: phone.refreshToken });
                expect(loggedOut.statusCode).toBe(503);
                expect(loggedOut.headers["cache-control"]).toBe("no-store");
            });

            // Nothing was ended on the failed check.
            expect(await deviceNamed(gus, "App: Blip")).toBeDefined();
            expect((await post("/api/users/refresh", { refreshToken: phone.refreshToken })).statusCode).toBe(200);
            expect((await post("/api/users/refresh", {}, {}, cookies)).statusCode).toBe(200);
        });

        it("a revoked device still gets 401, never 503", async () => {
            const phone = await pairedPhone(gus, "Revoked");
            const row = await deviceNamed(gus, "App: Revoked");
            expect(row).toBeDefined();
            const deleted = await signedInject(app, gus.key, "DELETE", `/api/content/system/userDevicesLoggedIn/${hidOf(row?._hid)}`);
            expect(deleted.statusCode).toBe(200);

            expect((await post("/api/users/refresh", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
            expect((await post("/api/users/logout", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
        });
    });

    describe("revocation", () => {
        it("after a logout under Devices, the refresh token buys neither an access token nor an embedded token", async () => {
            const erin = await createPasswordAccount("erin");
            const session = await login(erin);
            const cookies = { "x-refreshToken": session.refreshToken };
            const phone = await pairedPhone(erin, "Lost phone");

            // Control: the browser session passes the session check (the app is unknown, so 404).
            const before = await app.inject({ method: "POST", url: "/api/apps/unknown-app/embedded-token", cookies });
            expect(before.statusCode).toBe(404);

            // Devices > Logout, as the user, on every session: the browser sign-ins and the phone.
            const rows = await devicesOf(erin);
            expect(rows.map((row) => row.device).sort()).toEqual(["App: Lost phone", "Browser", "Browser"]);
            for (const row of rows) {
                const id = hidOf(row._hid);
                const deleted = await signedInject(app, erin.key, "DELETE", `/api/content/system/userDevicesLoggedIn/${id}`);
                expect(deleted.statusCode).toBe(200);
            }

            const after = await app.inject({ method: "POST", url: "/api/apps/unknown-app/embedded-token", cookies });
            expect(after.statusCode).toBe(401);
            expect((await post("/api/users/refresh", {}, {}, cookies)).statusCode).toBe(401);
            expect((await post("/api/users/refresh", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
        });

        it("once the user is deleted, refresh, pairing and the access token are refused", async () => {
            const frank = await createPasswordAccount("frank");
            const phone = await pairedPhone(frank, "Frank's phone");
            const pending = await mint(frank, await login(frank));

            // Control: everything holds before the delete.
            expect((await withToken("GET", "/api/users/info", phone.token)).statusCode).toBe(200);

            const deleted = await signedInject(app, adminKey, "DELETE", `/api/content/system/users/${frank.hid}`);
            expect(deleted.statusCode).toBe(200);

            expect((await post("/api/users/refresh", { refreshToken: phone.refreshToken })).statusCode).toBe(401);
            expect((await withToken("GET", "/api/users/info", phone.token)).statusCode).toBe(401);
            const paired = await pair(pending.token, "After delete");
            expect(paired.statusCode).toBe(401);
            expect(paired.json()).toEqual({ reason: "invalid", readableOnUi: false });
        });
    });

    describe("media cookie", () => {
        let gina: IPasswordAccount;
        /** No asset has this id: a media GET that passes authentication answers 404, not 401. */
        const blobUrl = `/api/assets/${new HerpId("Content__system__assets").toString()}/blob`;

        /** The x-accessToken cookie a response sets, or undefined. */
        const accessCookie = (response: LightMyRequestResponse) => response.cookies.find((cookie) => cookie.name === "x-accessToken");

        beforeAll(async () => {
            gina = await createPasswordAccount("gina");
        });

        it("mirrors a browser session's Bearer token into the cookie, and a media GET passes with that cookie alone", async () => {
            const session = await login(gina);

            const response = await withToken("POST", "/api/users/media-cookie", session.token);
            expect(response.statusCode).toBe(204);
            expect(response.headers["cache-control"]).toBe("no-store");
            expect(response.body).toBe("");
            const cookie = accessCookie(response);
            expect(cookie?.value).toBe(session.token);
            expect(cookie?.httpOnly).toBe(true);

            // Control: without the cookie the media GET is refused.
            expect((await app.inject({ method: "GET", url: blobUrl })).statusCode).toBe(401);
            const media = await app.inject({ method: "GET", url: blobUrl, cookies: { "x-accessToken": String(cookie?.value) } });
            expect(media.statusCode).toBe(404);
        });

        it("is what opens an app's ui: anonymous reads are refused, a cookie or a Bearer token passes", async () => {
            const session = await login(gina);
            // No app has this name: a request that passes authentication answers 404, not 401.
            const uiUrl = "/apps/no-such-app/ui/widgets/widgets.js";

            expect((await app.inject({ method: "GET", url: uiUrl })).statusCode).toBe(401);
            expect((await app.inject({ method: "HEAD", url: uiUrl })).statusCode).toBe(401);
            expect((await app.inject({ method: "GET", url: uiUrl, cookies: { "x-accessToken": session.token } })).statusCode).toBe(404);
            expect((await withToken("GET", uiUrl, session.token)).statusCode).toBe(404);
        });

        it("mirrors a paired phone's token unchanged: nothing is minted", async () => {
            const phone = await pairedPhone(gina, "Gina's phone");

            const response = await withToken("POST", "/api/users/media-cookie", phone.token);
            expect(response.statusCode).toBe(204);
            expect(accessCookie(response)?.value).toBe(phone.token);
            expect(response.cookies.map((cookie) => cookie.name)).toEqual(["x-accessToken"]);

            const media = await app.inject({ method: "GET", url: blobUrl, cookies: { "x-accessToken": phone.token } });
            expect(media.statusCode).toBe(404);
        });

        it("is refused without a Bearer token (401), for an api key (403) and for an embedded token", async () => {
            const anonymous = await app.inject({ method: "POST", url: "/api/users/media-cookie" });
            expect(anonymous.statusCode).toBe(401);
            expect(accessCookie(anonymous)).toBeUndefined();

            const viaKey = await signedInject(app, gina.key, "POST", "/api/users/media-cookie");
            expect(viaKey.statusCode).toBe(403);
            expect(viaKey.json()).toEqual({ reason: "credential", readableOnUi: false });
            expect(accessCookie(viaKey)).toBeUndefined();

            const session = await login(gina);
            const embedded = jwt.sign({ id: gina.hid, access: true, embedded: true, sid: "shop" }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
            const viaEmbedded = await withToken("POST", "/api/users/media-cookie", embedded);
            expect(viaEmbedded.statusCode).toBe(403);
            expect(accessCookie(viaEmbedded)).toBeUndefined();

            // The refresh token is no access token either.
            const viaRefresh = await withToken("POST", "/api/users/media-cookie", session.refreshToken);
            expect(viaRefresh.statusCode).toBe(401);
            expect(accessCookie(viaRefresh)).toBeUndefined();
        });
    });

    describe("embedded token with a Bearer access token", () => {
        let hank: IPasswordAccount;

        /** POST embedded-token for the stubbed app "shop". */
        const embeddedToken = (headers: Record<string, string> = {}, cookies?: Record<string, string>): Promise<LightMyRequestResponse> =>
            app.inject({ method: "POST", url: "/api/apps/shop/embedded-token", headers, cookies });

        beforeAll(async () => {
            hank = await createPasswordAccount("hank");
        });

        beforeEach(() => {
            // The registry knows one app, "shop"; the route reads only its name.
            jest.spyOn(AppService.getInstance(), "getApps").mockReturnValue(
                { data: [{ name: "shop" }], length: 1 } as unknown as ReturnType<AppService["getApps"]>,
            );
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        /** The claims of a minted embedded token. */
        function claimsOf(response: LightMyRequestResponse): { id: string; sid?: string; embedded?: boolean } {
            expect(response.statusCode).toBe(200);
            return jwt.decode(response.json<{ token: string }>().token) as { id: string; sid?: string; embedded?: boolean };
        }

        it("mints for a browser session's Bearer token and for a paired phone's", async () => {
            const session = await login(hank);
            const browser = claimsOf(await embeddedToken(bearer(session.token)));
            expect(browser).toMatchObject({ id: hank.hid, sid: "shop", embedded: true });

            const phone = await pairedPhone(hank, "Hank's phone");
            const paired = claimsOf(await embeddedToken(bearer(phone.token)));
            expect(paired).toMatchObject({ id: hank.hid, sid: "shop", embedded: true });
        });

        it("still mints from the refresh cookie when no Authorization header is sent", async () => {
            const session = await login(hank);
            const minted = claimsOf(await embeddedToken({}, { "x-refreshToken": session.refreshToken }));
            expect(minted).toMatchObject({ id: hank.hid, sid: "shop" });
        });

        it("refuses an embedded token, the refresh token and an api key in the header", async () => {
            const session = await login(hank);
            const embedded = (await embeddedToken(bearer(session.token))).json<{ token: string }>().token;

            expect((await embeddedToken(bearer(embedded))).statusCode).toBe(401);
            expect((await embeddedToken(bearer(session.refreshToken))).statusCode).toBe(401);
            expect((await embeddedToken(bearer(`${hank.key.keyId}.${hank.key.secret}`))).statusCode).toBe(401);
            expect((await signedInject(app, hank.key, "POST", "/api/apps/shop/embedded-token")).statusCode).toBe(401);
        });

        it("falls back to the refresh cookie only without an Authorization header", async () => {
            const session = await login(hank);
            const cookies = { "x-refreshToken": session.refreshToken };
            const expired = jwt.sign({ id: hank.hid, access: true, exp: Math.floor(Date.now() / 1000) - 60 }, Configs.getServerConfigs().jwtSecret);

            // A refused header is not rescued by a valid cookie: neither an expired Bearer token,
            // an api key signature, nor a header of another scheme.
            expect((await embeddedToken(bearer(expired), cookies)).statusCode).toBe(401);
            expect((await embeddedToken(bearer(`${hank.key.keyId}.${hank.key.secret}`), cookies)).statusCode).toBe(401);
            expect((await embeddedToken({ authorization: "Basic aGFuazpzZWNyZXQ=" }, cookies)).statusCode).toBe(401);
            expect((await embeddedToken({ authorization: "" }, cookies)).statusCode).toBe(401);

            // Control: the same cookie alone mints.
            expect((await embeddedToken({}, cookies)).statusCode).toBe(200);
        });

        it("refuses a deleted user's Bearer token", async () => {
            const ivan = await createPasswordAccount("ivan");
            const session = await login(ivan);
            expect((await embeddedToken(bearer(session.token))).statusCode).toBe(200);

            const deleted = await signedInject(app, adminKey, "DELETE", `/api/content/system/users/${ivan.hid}`);
            expect(deleted.statusCode).toBe(200);

            expect((await embeddedToken(bearer(session.token))).statusCode).toBe(401);
        });
    });

});
