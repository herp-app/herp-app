import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { SearchResult } from "../search/SearchEngine.js";
import type { IDelegatedTokenClaims } from "../apps/delegation/userDelegation.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import { jest } from "@jest/globals";
import Crypto from "crypto";
import http from "node:http";
import jwt from "jsonwebtoken";
import { APP_CALLER_HEADER, APP_USER_TOKEN_HEADER } from "herp-types/utils";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import {
    buildRestApp,
    createAccount,
    createApiKey,
    hidOf,
    installViaRest,
    signedInject,
    signedInjectAsUser,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import AppService from "../apps/AppService.js";
import { mintUserToken } from "../apps/delegation/userDelegation.js";
import { appUserEmail } from "../apps/model/appUser.js";
import UserService from "../user/UserService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { getHid } from "../utils/helper.js";

/**
 * @file The whole way of an app acting as a user, over the real REST stack and a real HTTP upstream:
 * a caller reaches an app through the core's proxy (`/apps/<app>/api/*`), the app gets a user token
 * minted for exactly its record and reads the core back with it, and that read answers as the user:
 * the read a tool list probes with passes for a reader and for a readOwn role, and refuses a user
 * without rights with a plain 403. A calling app's token is minted on, never past its own expiry.
 * An app's own key, a target without the grant and the ui proxy forward no token. The ui proxy
 * needs a login, only reads and refuses a token a client sends along.
 * Refusal reasons, header stripping and node tokens have their own specs.
 */

const NOTES = "/api/content/crm/notes";
/** The read the mcp app's tool list probes with: one hid, as the user. */
const PROBE = `${NOTES}/hids?limit=1`;
const TARGET_API = "/apps/target-app/api/mcp";
const TARGET_UI = "/apps/target-app/ui/api/mcp";
/** A page of the target's ui: what the ui proxy still passes, to a logged-in reader. */
const TARGET_PAGE = "/apps/target-app/ui/index.html";
const UNGRANTED_API = "/apps/plain-app/api/mcp";
const MESSAGE = { jsonrpc: "2.0", id: 1, method: "tools/list" };

const bundle = ConfigurationGenerator.bundles.bundle({ name: "crm" });
/** A plain content type: its records are owned by their creator (`createdBy`). */
const notes = ConfigurationGenerator.entities.entity({
    numberOfFields: 0,
    name: "notes",
    bundle: bundle._hid.toString(),
    fields: [
        { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
    ],
});

// The proxy builds its upstream as `http://<host>:<port>`, so the generator's host, which holds the
// scheme, is overridden. The port is the upstream's, known once it listens.
/** Installed and granted: the app the calls go to. */
const targetApp = { ...ConfigurationGenerator.apps.app(), name: "target.app", host: "127.0.0.1", installed: true, actAsUser: true };
/** Installed, without the grant. */
const plainApp = { ...ConfigurationGenerator.apps.app(), name: "plain.app", host: "127.0.0.1", installed: true };
/** Installed and granted: the app that calls another app with a token of its own. */
const callingApp = { ...ConfigurationGenerator.apps.app(), name: "calling.app", installed: true, actAsUser: true };

/** One request as it arrived at the upstream. */
interface IUpstreamCall {
    url: string;
    headers: IncomingHttpHeaders;
    body: string;
}

interface IUpstream {
    port: number;
    calls: Array<IUpstreamCall>;
    /** What the app does with a request's user token; the answer travels back through the proxy. */
    callBack?: (token: string) => Promise<LightMyRequestResponse>;
    close: () => Promise<void>;
}

/** An app's record, the service user an install creates for it, and that user's api key. */
interface IInstalledApp {
    record: string;
    serviceUser: string;
    key: IApiKeyPair;
}

/** A fake app on a real port: records what it received and answers as its `callBack` does, or with `{ received: true }`. */
function startUpstream(): Promise<IUpstream> {
    return new Promise((resolve) => {
        const calls: Array<IUpstreamCall> = [];
        const server = http.createServer((req, res) => {
            const chunks: Array<Buffer> = [];
            req.on("data", (chunk: Buffer) => chunks.push(chunk));
            req.on("end", () => {
                calls.push({ url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString() });
                const token = req.headers[APP_USER_TOKEN_HEADER];
                const answer = upstream.callBack && typeof token === "string" ? upstream.callBack(token) : undefined;
                res.setHeader("content-type", "application/json");
                Promise.resolve(answer).then(
                    (response) => {
                        res.statusCode = response?.statusCode ?? 200;
                        res.end(response ? response.payload : JSON.stringify({ received: true }));
                    },
                    (error: Error) => {
                        res.statusCode = 500;
                        res.end(JSON.stringify({ message: error.message }));
                    },
                );
            });
        });
        const upstream: IUpstream = {
            port: 0,
            calls,
            close: () => new Promise((done) => server.close(() => done())),
        };
        server.listen(0, "127.0.0.1", () => {
            upstream.port = (server.address() as AddressInfo).port;
            resolve(upstream);
        });
    });
}

describe("An app acting as a user, through the core's proxy and back", () => {

    const test = new TestSetup();
    let app: FastifyInstance;
    let upstream: IUpstream;

    let admin: IAccount;
    let reader: IAccount;
    let nobody: IAccount;
    let own: IAccount;
    let target: IInstalledApp;
    let calling: IInstalledApp;

    /** The service user an install creates for an app (performInstall), plus its api key. */
    async function installedApp(record: Pick<typeof targetApp, "_hid" | "name">, creatorHid: string): Promise<IInstalledApp> {
        const serviceUser = new HerpId("Content__system__users").toString();
        await UserService.getInstance().createUser({
            _hid: serviceUser,
            username: record.name,
            realName: record.name,
            email: appUserEmail(record.name),
            password: Crypto.randomBytes(18).toString("base64url"),
            language: "en",
            roles: [],
            userType: ["app"],
        }, { creatorUserId: creatorHid });
        return { record: String(record._hid), serviceUser, key: await createApiKey(serviceUser, record.name) };
    }

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    async function createNote(account: IAccount, title: string): Promise<string> {
        const created = await signedInject(app, account.key, "POST", NOTES, { title });
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    /** `caller` reaches the target through the proxy; the target calls the core back with the token it got. */
    function throughChain(caller: IAccount, method: Method, url: string, payload?: Record<string, unknown>): Promise<LightMyRequestResponse> {
        upstream.callBack = (token) => signedInjectAsUser(app, target.key, method, url, token, payload);
        return signedInject(app, caller.key, "POST", TARGET_API, MESSAGE);
    }

    /** The one request the upstream received. */
    function onlyCall(): IUpstreamCall {
        expect(upstream.calls).toHaveLength(1);
        return upstream.calls[0];
    }

    function claimsOf(call: IUpstreamCall): IDelegatedTokenClaims {
        const token = call.headers[APP_USER_TOKEN_HEADER];
        expect(token).toEqual(expect.any(String));
        return jwt.decode(token as string) as IDelegatedTokenClaims;
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        upstream = await startUpstream();
        test.addConfiguration(bundle);
        test.addConfiguration(notes);
        test.addConfiguration({ ...targetApp, port: upstream.port });
        test.addConfiguration({ ...plainApp, port: upstream.port });
        test.addConfiguration(callingApp);
        await test.enableMongoAdapter();
        await test.beforeAll();
        await AppService.getInstance().init();
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        app = await buildRestApp();
    });

    beforeEach(async () => {
        ({ admin } = await installViaRest(app));
        const readNotes = await createRole("Read notes", [
            { label: "Read notes", type: "allow", schema: "Content__crm__notes", actions: ["read"] },
        ]);
        const ownNotes = await createRole("Own notes", [
            { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn"] },
        ]);
        reader = await createAccount("reader", [readNotes], admin.hid);
        // Without any role: the installation's User role holds Content: all.
        nobody = await createAccount("nobody", [], admin.hid);
        own = await createAccount("own", [ownNotes], admin.hid);
        target = await installedApp(targetApp, admin.hid);
        calling = await installedApp(callingApp, admin.hid);
        upstream.calls.length = 0;
        upstream.callBack = undefined;
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        await upstream?.close();
        await test.afterAll();
    });

    describe("a person's key", () => {

        it("reaches the app with a token of that person for exactly the app's record, without the signature", async () => {
            const response = await signedInject(app, reader.key, "POST", TARGET_API, MESSAGE);

            expect(response.statusCode).toBe(200);
            const call = onlyCall();
            expect(call.url).toBe("/api/mcp");
            expect(JSON.parse(call.body)).toEqual(MESSAGE);
            expect(call.headers[APP_CALLER_HEADER]).toBe(reader.hid);
            expect(call.headers.authorization).toBeUndefined();
            expect(claimsOf(call)).toMatchObject({ id: reader.hid, sid: target.record });
        });
    });

    describe("the app's read back with that token", () => {

        it("passes for a reader", async () => {
            const note = await createNote(admin, "A note");

            const probe = await throughChain(reader, "GET", PROBE);

            expect(probe.statusCode).toBe(200);
            expect(probe.json<IListResponse<string>>().data).toEqual([note]);
        });

        it("refuses a user without rights with a plain 403, whose search finds nothing", async () => {
            await createNote(admin, "A note");

            const probe = await throughChain(nobody, "GET", PROBE);
            const list = await throughChain(nobody, "GET", NOTES);
            const search = await throughChain(nobody, "POST", "/api/content/search", { types: ["crm/notes"] });

            expect(probe.statusCode).toBe(403);
            // A reason (delegated-*) would mean the token was refused, not that a right is missing.
            expect(probe.json()).not.toHaveProperty("reason");
            expect(list.statusCode).toBe(403);
            expect(search.statusCode).toBe(200);
            expect(search.json<SearchResult>().hits).toEqual([]);
        });

        it("passes for a readOwn role, and the list shows only the user's rows", async () => {
            const owned = await createNote(own, "Own note");
            await createNote(admin, "Someone else's note");

            const probe = await throughChain(own, "GET", PROBE);
            const list = await throughChain(own, "GET", NOTES);

            expect(probe.statusCode).toBe(200);
            expect(probe.json<IListResponse<string>>().data).toEqual([owned]);
            expect(list.statusCode).toBe(200);
            expect(list.json<IListResponse<IValues>>().data.map((record) => hidOf(record._hid))).toEqual([owned]);
        });
    });

    describe("an app calling another app with a token", () => {

        it("hands on a token for the target, of the same user, ending no later than its own", async () => {
            const note = await createNote(admin, "A note");
            const user = await UserService.getInstance().getUserById(reader.hid);
            // Shorter than the proxy's 120 s, so a token minted without the cap would outlive it.
            const parent = mintUserToken({ user, app: calling.record, ttlSeconds: 30 }) as string;
            upstream.callBack = (token) => signedInjectAsUser(app, target.key, "GET", PROBE, token);

            const response = await signedInjectAsUser(app, calling.key, "POST", TARGET_API, parent, MESSAGE);

            const call = onlyCall();
            const claims = claimsOf(call);
            expect(claims).toMatchObject({ id: reader.hid, sid: target.record });
            expect(claims.exp).toBeLessThanOrEqual((jwt.decode(parent) as IDelegatedTokenClaims).exp);
            expect(call.headers[APP_CALLER_HEADER]).toBe(reader.hid);
            expect(call.headers.authorization).toBeUndefined();
            // The minted token holds for the target's own signature.
            expect(response.statusCode).toBe(200);
            expect(response.json<IListResponse<string>>().data).toEqual([note]);
        });
    });

    describe("no token is forwarded", () => {

        it("for an app's own key, which names its service user as the caller", async () => {
            const response = await signedInject(app, calling.key, "POST", TARGET_API, MESSAGE);

            expect(response.statusCode).toBe(200);
            const call = onlyCall();
            expect(call.headers[APP_USER_TOKEN_HEADER]).toBeUndefined();
            expect(call.headers[APP_CALLER_HEADER]).toBe(calling.serviceUser);
        });

        it("to a target without the grant", async () => {
            const response = await signedInject(app, reader.key, "POST", UNGRANTED_API, MESSAGE);

            expect(response.statusCode).toBe(200);
            const call = onlyCall();
            expect(call.headers[APP_USER_TOKEN_HEADER]).toBeUndefined();
            expect(call.headers[APP_CALLER_HEADER]).toBe(reader.hid);
        });

        it("through the ui proxy, whatever token a client sends along", async () => {
            const forged = jwt.sign({ id: reader.hid, sid: target.record, act: true }, "not-the-core-secret", { expiresIn: 60 });

            // The ui proxy only reads, so a write to the app's api through it never gets there.
            const write = await app.inject({ method: "POST", url: TARGET_UI, payload: MESSAGE, headers: { [APP_USER_TOKEN_HEADER]: forged } });
            expect(write.statusCode).toBe(405);
            expect(upstream.calls).toHaveLength(0);

            // A token sent along never counts on its own, also not on the ui.
            const withToken = await signedInjectAsUser(app, reader.key, "GET", TARGET_PAGE, forged);
            expect(withToken.statusCode).toBe(401);
            expect(withToken.json()).toMatchObject({ reason: "delegated-invalid" });
            expect(upstream.calls).toHaveLength(0);

            // A logged-in reader gets the page, and the granted app gets no token for it.
            const page = await signedInject(app, reader.key, "GET", TARGET_PAGE);
            expect(page.statusCode).toBe(200);
            const call = onlyCall();
            expect(call.url).toBe("/index.html");
            expect(call.headers[APP_USER_TOKEN_HEADER]).toBeUndefined();
            expect(call.headers[APP_CALLER_HEADER]).toBe(reader.hid);
        });
    });
});
