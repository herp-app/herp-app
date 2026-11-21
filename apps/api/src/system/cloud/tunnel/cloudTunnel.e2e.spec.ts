import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import type { FastifyInstance } from "fastify";
import { jest } from "@jest/globals";
import nconf from "nconf";
import type { CloudConnectEntitlementState } from "herp-types";
import { contentTypeOf, hidHex, toHid } from "herp-types";
import { CLOUD_TUNNEL_HOST } from "herp-types/cloud";
import type { CloudTransferOpenAnswer, ICloudErrorBody, ICloudResponse } from "herp-types/cloud";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, RolePermission } from "../../../../test/restHarness.js";
import TestSetup from "../../../../test/TestSetup.js";
import { StubCloudApi } from "../../../../test/stubCloudApi.js";
import { ManualScheduler } from "../../../../test/manualScheduler.js";
import { StubTransferRelay } from "../../../../test/stubTransferRelay.js";
import { apiKeyHid, buildRestApp, createAccount, installViaRest, signedInject, storedValues } from "../../../../test/restHarness.js";
import SocketService from "../../../api/websocket/SocketService.js";
import BundleService from "../../bundles/BundleService.js";
import InMemorySearchAdapter from "../../../adapters/search/InMemorySearchAdapter.js";
import CloudResolver from "../../../resolvers/CloudResolver.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../../resolvers/CoreUpdateResolver.js";
import { setSearchEngine } from "../../search/SearchEngineFactory.js";
import UserService from "../../user/UserService.js";
import { getHid } from "../../utils/helper.js";
import CloudAuditLog from "../CloudAuditLog.js";
import type { ICloudAuditEntry } from "../CloudAuditLog.js";
import CloudConnectService from "../CloudConnectService.js";
import CloudIdentityService from "../CloudIdentityService.js";
import CloudStateStore from "../CloudStateStore.js";
import CloudEnvelopeHandler from "./CloudEnvelopeHandler.js";
import type { ICloudEnvelopeHandlerOptions, ICloudPublicApp } from "./CloudEnvelopeHandler.js";
import CloudEnvelopeGuard, { CLOUD_ENVELOPE_HEADER, CLOUD_TUNNEL_REMOTE_ADDRESS } from "./envelopeGuard.js";

/**
 * @file End to end tests of herp Cloud envelopes through the real REST stack. They cover who gets
 * through, the envelope guard, the limits, the entitlement, cloud access on the api key, and
 * transfers of large files streamed through the same guard and auth.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/** What makes an identity manager: users, roles and tenants are theirs to write. */
const IDENTITY_GRANTS: Array<RolePermission> = [
    { label: "Identity", type: "allow", schema: "System__identity", actions: ["manage"] },
    { label: "Users", type: "allow", schema: "Content__system__users", actions: ["all"] },
];
const MIB = 1024 * 1024;

/** A fresh pairing code: opaque to the core, which only trims it. */
function newCode(): string {
    return `pair-${randomInt(1_000_000_000)}`;
}

function errorOf(response: ICloudResponse): ICloudErrorBody {
    return JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString("utf8")) as ICloudErrorBody;
}

function jsonOf<T>(response: ICloudResponse): T {
    return JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString("utf8")) as T;
}

/** Waits for `condition`, a little at a time, and gives up after `timeoutMs` instead of hanging the run. */
async function until(condition: () => boolean, what: string, timeoutMs: number = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
        if (Date.now() > deadline) {
            throw new Error(`Gave up waiting for ${what}.`);
        }
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
}

/** A gate a held route waits on until the spec opens it. */
class Gate {
    private _open!: () => void;
    readonly opened = new Promise<void>((resolve) => {
        this._open = resolve;
    });

    open(): void {
        this._open();
    }
}

/** What reached a route through the tunnel, after the guard. */
interface IReached {
    url: string;
    headers: Record<string, string | Array<string> | undefined>;
    userHid: string;
}

/**
 * The tunnel's envelopes through the core's real REST stack: the handler bridges the Bearer and
 * injects; the envelope guard, the unchanged api-key auth, CloudResolver and the routes'
 * own permission checks decide. What a caller may do through herp Cloud is what its herp user may
 * do, on the data plane only, with a key an administrator opened to the cloud, and never with
 * administrator rights.
 */
describe("herp Cloud envelopes through the REST stack", () => {

    const test = new TestSetup();
    let root: string;
    let app: FastifyInstance;
    let audit: CloudAuditLog;
    let scheduler: ManualScheduler;
    let reached: Array<IReached>;
    let gate: Gate;

    let admin: IAccount;
    let paula: IAccount;
    let nina: IAccount;
    let ida: IAccount;
    /** Paula's key with cloud access, issued by the administrator. */
    let paulaCloudKey: IApiKeyPair;
    /** Nina's key with cloud access; her role grants nothing. */
    let ninaCloudKey: IApiKeyPair;
    /** Ida's key with cloud access; besides the user role she manages identities. */
    let idaCloudKey: IApiKeyPair;

    const bearerOf = (key: IApiKeyPair): string => `Bearer ${key.keyId}.${key.secret}`;

    function envelopeFor(key: IApiKeyPair, method: string, path: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
        const { headers, ...rest } = extra as { headers?: Record<string, string> };
        return { id: randomUUID(), method, path, headers: { authorization: bearerOf(key), ...headers }, ...rest };
    }

    function handlerWith(options: Partial<ICloudEnvelopeHandlerOptions> = {}): CloudEnvelopeHandler {
        return new CloudEnvelopeHandler({ server: app, audit, scheduler, now: scheduler.now, ...options });
    }

    /** Hands an envelope to the handler; `acked` resolves with its ack, `done` once its slot is free. */
    function send(handler: CloudEnvelopeHandler, envelope: unknown): { acked: Promise<ICloudResponse>; done: Promise<void> } {
        let ack!: (response: ICloudResponse) => void;
        const acked = new Promise<ICloudResponse>((resolve) => {
            ack = resolve;
        });
        return { acked, done: handler.handle(envelope, ack) };
    }

    async function through(envelope: unknown, handler: CloudEnvelopeHandler = handlerWith()): Promise<ICloudResponse> {
        const { acked, done } = send(handler, envelope);
        const response = await acked;
        await done;
        return response;
    }

    async function auditLines(): Promise<Array<ICloudAuditEntry>> {
        await audit.flush();
        const file = audit.fileFor(scheduler.now());
        return Fs.existsSync(file) ? Fs.readFileSync(file, "utf-8").trim().split("\n").map((line) => JSON.parse(line) as ICloudAuditEntry) : [];
    }

    /** A key the administrator issues for `owner`, with cloud access as given; its secret is revealed once. */
    async function issueKey(owner: string, cloudAccess: boolean): Promise<IApiKeyPair> {
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/userApiKeys", { label: `cloud ${owner}`, createdBy: owner, cloudAccess });
        expect(created.statusCode).toBe(200);
        const body = created.json<IValues>();
        return { keyId: hidHex(getHid(body)), secret: String(body.secret) };
    }

    beforeAll(async () => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "cloud-connect-tunnel-"));
        nconf.set("cloud", { enabled: true, keyPath: Path.join(root, "keys", "instance.pem"), dataPath: Path.join(root, "data") });
        await test.enableMongoAdapter();
        await test.beforeAll();
        setSearchEngine(new InMemorySearchAdapter());
        // The permission catalogue as bootstrapSystem primes it.
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        CloudResolver.getInstance();

        app = await buildRestApp({
            extraRoutes: (fastify) => {
                // Behind the guard and the auth: what reached a route through the tunnel, and the
                // levers of the limit cases, pulled through x-tenant, which the tunnel passes on.
                fastify.addHook("preHandler", async (request, reply) => {
                    if (!request.cloudEnvelope) {
                        return;
                    }
                    reached.push({ url: request.url, headers: { ...request.headers }, userHid: String(request.User?._hid) });
                    const lever = request.headers["x-tenant"];
                    if (lever === "hold") {
                        await gate.opened;
                    }
                    if (lever === "large") {
                        return reply.type("application/octet-stream").send(Buffer.alloc(MIB + 1));
                    }
                    if (lever === "upload-echo") {
                        // Reads the multipart file the way the asset upload does, and tells what arrived.
                        const file = await request.file();
                        const hash = createHash("sha256");
                        let bytes = 0;
                        for await (const chunk of file.file) {
                            hash.update(chunk as Buffer);
                            bytes += (chunk as Buffer).byteLength;
                        }
                        return reply.send({ bytes, sha256: hash.digest("hex"), filename: file.filename });
                    }
                });
            },
        });
        let userRoleHid: string;
        ({ admin, userRoleHid } = await installViaRest(app));
        paula = await createAccount("paula", [userRoleHid], admin.hid);
        const nothing = await UserService.getInstance().createRole({ title: "Nothing", type: "custom", permissions: [] as Array<RolePermission> }, admin.hid);
        nina = await createAccount("nina", [nothing._hid.toString()], admin.hid);
        const identity = await UserService.getInstance().createRole({ title: "Identity managers", type: "custom", permissions: IDENTITY_GRANTS }, admin.hid);
        ida = await createAccount("ida", [userRoleHid, identity._hid.toString()], admin.hid);

        paulaCloudKey = await issueKey(paula.hid, true);
        ninaCloudKey = await issueKey(nina.hid, true);
        idaCloudKey = await issueKey(ida.hid, true);
        // The administrator opens their own key to the cloud, too; the tunnel refuses it all the same.
        expect((await signedInject(app, admin.key, "PUT", `/api/content/system/userApiKeys/${apiKeyHid(admin.key)}`, { cloudAccess: true })).statusCode).toBe(200);
    });

    beforeEach(() => {
        scheduler = new ManualScheduler(Date.now());
        audit = new CloudAuditLog({ logDir: Path.join(root, `logs-${randomInt(1_000_000)}`), now: scheduler.now, retentionDays: () => 90, log: () => undefined });
        reached = [];
        gate = new Gate();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        // A spec that failed half-way must not leave a route waiting.
        gate.open();
    });

    afterAll(async () => {
        nconf.set("cloud", undefined);
        await app?.close();
        await test.afterAll();
        Fs.rmSync(root, { recursive: true, force: true });
    });

    describe("who gets through", () => {
        it("serves a data route to a key with cloud access, as its user", async () => {
            const response = await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"));
            expect(response.status).toBe(200);
            expect(getHid(jsonOf<{ user: IValues }>(response).user)).toBe(paula.hid);
            expect(reached.map((entry) => entry.userHid)).toEqual([paula.hid]);

            const [line] = await auditLines();
            expect(line).toMatchObject({ method: "GET", path: "/api/users/info", keyId: paulaCloudKey.keyId, userHid: paula.hid, status: 200, outcome: "answered" });
        });

        it("replaces the Bearer with the api-key signature: the secret never reaches a route", async () => {
            const response = await through(envelopeFor(paulaCloudKey, "GET", "/api/content/system/users", {
                query: `filter=${encodeURIComponent(JSON.stringify({ fields: { username: { $eq: "paula" } } }))}`,
                headers: { date: "Mon, 12 Oct 2026 10:00:00 GMT", accept: "application/json" },
            }));
            expect(response.status).toBe(200);
            const [entry] = reached;
            expect(entry.url.startsWith("/api/content/system/users?filter=")).toBe(true);
            expect(String(entry.headers.authorization)).toMatch(/^Signature keyId="[0-9a-f]{24}",algorithm="hmac-sha256",headers="\(request-target\) host date",signature="/);
            expect(entry.headers.host).toBe(CLOUD_TUNNEL_HOST);
            expect(entry.headers.date).not.toBe("Mon, 12 Oct 2026 10:00:00 GMT");
            expect(entry.headers[CLOUD_ENVELOPE_HEADER]).toBeUndefined();
            expect(JSON.stringify(entry.headers)).not.toContain(paulaCloudKey.secret);
            // The audit keeps the path, not the query.
            expect((await auditLines())[0].path).toBe("/api/content/system/users");
        });

        it("refuses a key without cloud access with bearer-invalid, and reads the flag at every request", async () => {
            const response = await through(envelopeFor(paula.key, "GET", "/api/users/info"));
            expect(response.status).toBe(401);
            expect(errorOf(response).code).toBe("bearer-invalid");
            expect(reached).toHaveLength(0);
            const [line] = await auditLines();
            expect(line).toMatchObject({ keyId: paula.key.keyId, status: 401, outcome: "refused:bearer-invalid" });
            expect(line.userHid).toBeUndefined();

            // The administrator closes the cloud key: the same key is refused from the next request on.
            const keyHid = toHid(contentTypeOf("system", "userApiKeys"), paulaCloudKey.keyId);
            try {
                expect((await signedInject(app, admin.key, "PUT", `/api/content/system/userApiKeys/${keyHid}`, { cloudAccess: false })).statusCode).toBe(200);
                expect(errorOf(await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"))).code).toBe("bearer-invalid");
            } finally {
                expect((await signedInject(app, admin.key, "PUT", `/api/content/system/userApiKeys/${keyHid}`, { cloudAccess: true })).statusCode).toBe(200);
            }
            expect((await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"))).status).toBe(200);
        });

        it("refuses a wrong secret in the core's own auth, and audits no caller", async () => {
            const response = await through(envelopeFor({ keyId: paulaCloudKey.keyId, secret: "not-the-secret" }, "GET", "/api/users/info"));
            expect(response.status).toBe(401);
            expect(reached).toHaveLength(0);
            const [line] = await auditLines();
            expect(line).toMatchObject({ keyId: paulaCloudKey.keyId, status: 401, outcome: "answered" });
            expect(line.userHid).toBeUndefined();

            expect((await through(envelopeFor({ keyId: "f".repeat(24), secret: "whatever" }, "GET", "/api/users/info"))).status).toBe(401);
        });

        it("answers 403 to a user without the rights, as the route decides", async () => {
            expect((await through(envelopeFor(ninaCloudKey, "GET", "/api/users/info"))).status).toBe(200);
            const response = await through(envelopeFor(ninaCloudKey, "GET", "/api/content/system/roles"));
            expect(response.status).toBe(403);
            const lines = await auditLines();
            expect(lines.map((line) => [line.status, line.userHid, line.outcome])).toEqual([[200, nina.hid, "answered"], [403, undefined, "answered"]]);
        });

        it("refuses an administrator's key with forbidden, whatever the route", async () => {
            for (const path of ["/api/users/info", "/api/content/system/roles"]) {
                const response = await through(envelopeFor(admin.key, "GET", path));
                expect(response.status).toBe(403);
                expect(errorOf(response).code).toBe("forbidden");
            }
            expect(reached).toHaveLength(0);
            expect((await auditLines()).map((line) => [line.outcome, line.userHid])).toEqual([["refused:forbidden", undefined], ["refused:forbidden", undefined]]);
            // Locally the same key keeps its rights.
            expect((await signedInject(app, admin.key, "GET", "/api/content/system/roles")).statusCode).toBe(200);
        });

        it("refuses an identity manager's key with forbidden too: identity management is the admin plane", async () => {
            for (const path of ["/api/users/info", "/api/content/system/roles"]) {
                const response = await through(envelopeFor(idaCloudKey, "GET", path));
                expect({ path, status: response.status, code: errorOf(response).code }).toEqual({ path, status: 403, code: "forbidden" });
            }
            const passwordBefore = (await UserService.getInstance().getUserByEmail("nina@example.test")).password;
            const write = await through(envelopeFor(idaCloudKey, "PUT", `/api/content/system/users/${nina.hid}`, {
                body: Buffer.from(JSON.stringify({ roles: [...nina.roles, ...ida.roles], password: "Chosen-From-The-Internet-1!" })),
                headers: { "content-type": "application/json" },
            }));
            // Refused for the records it names already, before the caller is looked at.
            expect({ status: write.status, code: errorOf(write).code }).toEqual({ status: 404, code: "path-not-allowed" });
            expect(reached).toHaveLength(0);
            expect((await UserService.getInstance().getUserByEmail("nina@example.test")).password).toBe(passwordBefore);
            expect((await storedValues("users", nina.hid)).roles).toHaveLength(nina.roles.length);
            // Locally the same key keeps its rights.
            expect((await signedInject(app, ida.key, "GET", "/api/content/system/roles")).statusCode).toBe(200);
        });

        it("keeps users, roles, tenants, api keys and device sessions read-only, before any lookup", async () => {
            const systemBundle = BundleService.getInstance().getBundleByName("system")._hid.toString();
            const passwordBefore = (await UserService.getInstance().getUserByEmail("paula@example.test")).password;
            const keysBefore = (await signedInject(app, paula.key, "GET", "/api/content/system/userApiKeys")).json<{ length: number }>().length;
            const lookups = jest.spyOn(UserService.getInstance(), "getApiKeyData");
            const json = (value: Record<string, unknown>): Record<string, unknown> => ({ body: Buffer.from(JSON.stringify(value)), headers: { "content-type": "application/json" } });
            const writes: Array<[string, string, Record<string, unknown>]> = [
                ["PUT", `/api/content/system/users/${paula.hid}`, json({ password: "Chosen-From-The-Internet-1!" })],
                ["PUT", `/api/content/${systemBundle}/users/${paula.hid}`, json({ password: "Chosen-From-The-Internet-1!" })],
                ["PUT", `/api/content/syst%65m/users/${paula.hid}`, json({ password: "Chosen-From-The-Internet-1!" })],
                ["POST", "/api/content/system/userApiKeys", json({ label: "minted through the tunnel" })],
                ["DELETE", `/api/content/system/userApiKeys/${apiKeyHid(paula.key)}`, {}],
                ["POST", "/api/content/system/users/bulk", json({ action: "delete", hids: [nina.hid] })],
                ["POST", "/api/content/system/roles", json({ title: "From the internet", type: "custom", permissions: [] })],
                ["PUT", `/api/content/system/tenants/${"Content__system__tenants.6ace02123af550b0a7846545"}`, json({ title: "x" })],
                ["DELETE", `/api/content/system/userDevicesLoggedIn/${"Content__system__userDevicesLoggedIn.6ace02123af550b0a7846545"}`, {}],
            ];
            for (const [method, path, extra] of writes) {
                const response = await through(envelopeFor(paulaCloudKey, method, path, extra));
                expect({ method, path, status: response.status, code: errorOf(response).code }).toEqual({ method, path, status: 404, code: "path-not-allowed" });
            }
            expect(lookups).not.toHaveBeenCalled();
            expect(reached).toHaveLength(0);
            expect((await UserService.getInstance().getUserByEmail("paula@example.test")).password).toBe(passwordBefore);
            expect((await signedInject(app, paula.key, "GET", "/api/content/system/userApiKeys")).json<{ length: number }>().length).toBe(keysBefore);
            expect((await auditLines()).map((line) => line.outcome)).toEqual(writes.map(() => "refused:path-not-allowed"));

            // Reading stays possible through the tunnel, and writing locally.
            expect((await through(envelopeFor(paulaCloudKey, "GET", `/api/content/system/users/${paula.hid}`))).status).toBe(200);
            expect((await through(envelopeFor(paulaCloudKey, "GET", "/api/content/system/userApiKeys"))).status).toBe(200);
            expect((await signedInject(app, paula.key, "PUT", `/api/content/system/users/${paula.hid}`, { realName: "Paula" })).statusCode).toBe(200);
        });

        it("keeps the admin plane local: path-not-allowed before any lookup", async () => {
            const lookups = jest.spyOn(UserService.getInstance(), "getApiKeyData");
            for (const [method, path] of [["GET", "/api/cloud/status"], ["POST", "/api/apps/managed"], ["POST", "/api/system/restart"], ["POST", "/api/configuration/reload"], ["POST", "/api/users/login"], ["GET", "/apps/mcp/api/tools"], ["GET", "/index.html"]]) {
                const response = await through(envelopeFor(paulaCloudKey, method, path));
                expect({ path, status: response.status, code: errorOf(response).code }).toEqual({ path, status: 404, code: "path-not-allowed" });
            }
            expect(lookups).not.toHaveBeenCalled();
            expect(reached).toHaveLength(0);
        });
    });

    describe("the envelope guard", () => {
        const signature = `Signature keyId="${"0".repeat(24)}",algorithm="hmac-sha256",headers="(request-target) host date",signature="AAAA"`;

        it("re-checks the route Fastify chose, and refuses before the api-key lookup", async () => {
            const lookups = jest.spyOn(UserService.getInstance(), "getApiKeyData");
            for (const [method, url] of [["GET", "/api/cloud/status"], ["GET", "/api/permissions"], ["GET", "/api/nowhere"], ["GET", "/"], ["PUT", "/api/users/info"], ["GET", "/api/users/info/"], ["GET", "/documentation/json"]] as const) {
                const ticket = CloudEnvelopeGuard.getInstance().open({ id: randomUUID(), keyId: "0".repeat(24) });
                try {
                    const response = await app.inject({ method, url, remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, headers: { authorization: signature, [CLOUD_ENVELOPE_HEADER]: ticket.header } });
                    expect({ url, status: response.statusCode, code: response.json<ICloudErrorBody>().code }).toEqual({ url, status: 404, code: "path-not-allowed" });
                } finally {
                    ticket.close();
                }
            }
            expect(lookups).not.toHaveBeenCalled();
        });

        it("requires the bridged signature: no session token and no cookie", async () => {
            const ticket = CloudEnvelopeGuard.getInstance().open({ id: randomUUID(), keyId: paulaCloudKey.keyId });
            const token = "eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IngifQ.c2ln";
            try {
                for (const headers of [{ authorization: `Bearer ${token}` }, { cookie: `x-accessToken=${token}` }, {}]) {
                    const response = await app.inject({ method: "GET", url: "/api/users/info", remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, headers: { ...headers, [CLOUD_ENVELOPE_HEADER]: ticket.header } });
                    expect(response.statusCode).toBe(401);
                    expect(response.json<ICloudErrorBody>().code).toBe("bearer-invalid");
                }
            } finally {
                ticket.close();
            }
        });

        it("fails closed: the tunnel's address without a mark, a forged mark, a closed ticket", async () => {
            const ticket = CloudEnvelopeGuard.getInstance().open({ id: randomUUID(), keyId: paulaCloudKey.keyId });
            ticket.close();
            const cases: Array<{ remoteAddress: string; mark?: string }> = [
                { remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS },
                { remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, mark: `${"A".repeat(43)}.${randomUUID()}` },
                { remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, mark: ticket.header },
                { remoteAddress: "127.0.0.1", mark: "anything" },
            ];
            for (const { remoteAddress, mark } of cases) {
                const response = await app.inject({ method: "GET", url: "/api/users/info", remoteAddress, headers: { ...(mark !== undefined ? { [CLOUD_ENVELOPE_HEADER]: mark } : {}) } });
                expect(response.statusCode).toBe(404);
                expect(response.json<ICloudErrorBody>().code).toBe("path-not-allowed");
            }
            // An ordinary local request is not touched.
            expect((await signedInject(app, paula.key, "GET", "/api/users/info")).statusCode).toBe(200);
        });
    });

    describe("public app prefixes", () => {
        const gateway = async (prefix: string): Promise<ICloudPublicApp | undefined> => (prefix === "shop" ? { safeName: "gateway", entitled: true } : undefined);

        it("routes a prefix to the app api proxy, past the guard and the auth, as the key's user", async () => {
            const response = await through(envelopeFor(paulaCloudKey, "GET", "/shop/orders"), handlerWith({ publicApp: gateway }));
            // No app "gateway" runs here: the proxy itself answers, so the request got past the guard.
            expect(response.status).toBe(404);
            expect(jsonOf<{ message: string }>(response).message).toBe('No app "gateway" is installed.');
            const [line] = await auditLines();
            expect(reached.map((entry) => [entry.url, entry.userHid])).toEqual([["/apps/gateway/api/orders", paula.hid]]);
            expect(line).toMatchObject({ method: "GET", path: "/shop/orders", status: 404, outcome: "answered" });
        });

        it("lets an envelope routed to one app reach neither another app nor the core", async () => {
            for (const [method, url] of [["GET", "/apps/mcp/api/tools"], ["GET", "/apps/gateway/ui/index.html"], ["GET", "/api/users/info"]] as const) {
                const ticket = CloudEnvelopeGuard.getInstance().open({ id: randomUUID(), keyId: paulaCloudKey.keyId, app: "gateway" });
                try {
                    const response = await app.inject({ method, url, remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, headers: { [CLOUD_ENVELOPE_HEADER]: ticket.header } });
                    expect({ url, status: response.statusCode, code: response.json<ICloudErrorBody>().code }).toEqual({ url, status: 404, code: "path-not-allowed" });
                } finally {
                    ticket.close();
                }
            }
        });

        it("keeps the app api proxy closed to an envelope no prefix routed", async () => {
            const ticket = CloudEnvelopeGuard.getInstance().open({ id: randomUUID(), keyId: paulaCloudKey.keyId });
            try {
                const response = await app.inject({ method: "GET", url: "/apps/gateway/api/orders", remoteAddress: CLOUD_TUNNEL_REMOTE_ADDRESS, headers: { [CLOUD_ENVELOPE_HEADER]: ticket.header } });
                expect(response.json<ICloudErrorBody>().code).toBe("path-not-allowed");
            } finally {
                ticket.close();
            }
        });

        it("still refuses an administrator's key on an app", async () => {
            const response = await through(envelopeFor(admin.key, "GET", "/shop/orders"), handlerWith({ publicApp: gateway }));
            expect(response.status).toBe(403);
        });
    });

    describe("limits", () => {
        it("holds the slots of answered-but-running requests, answers instance-busy meanwhile, and frees them when the routes finish", async () => {
            const handler = handlerWith({ maxInFlight: 2 });
            const held = [0, 1].map(() => send(handler, envelopeFor(paulaCloudKey, "GET", "/api/users/info", { headers: { "x-tenant": "hold" } })));
            await until(() => reached.length === 2, "the held requests to reach their route");
            expect(errorOf(await send(handler, envelopeFor(paulaCloudKey, "GET", "/api/users/info")).acked).code).toBe("instance-busy");

            scheduler.advance(30_000);
            expect((await Promise.all(held.map((entry) => entry.acked))).map((response) => response.status)).toEqual([504, 504]);
            expect(handler.inFlight).toBe(2);
            expect((await send(handler, envelopeFor(paulaCloudKey, "GET", "/api/users/info")).acked).status).toBe(503);

            gate.open();
            await Promise.all(held.map((entry) => entry.done));
            expect((await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"), handler)).status).toBe(200);
            expect((await auditLines()).map((line) => line.outcome)).toEqual(["refused:instance-busy", "timeout", "timeout", "refused:instance-busy", "answered"]);
        });

        it("answers response-too-large for an answer above 1 MiB", async () => {
            const response = await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info", { headers: { "x-tenant": "large" } }));
            expect(response.status).toBe(502);
            expect(errorOf(response).code).toBe("response-too-large");
            expect((await auditLines())[0]).toMatchObject({ status: 502, outcome: "too-large" });
        });

        it("refuses a request body above 1 MiB before the inject", async () => {
            const response = await through(envelopeFor(paulaCloudKey, "POST", "/api/content/search", { body: Buffer.alloc(MIB + 1), headers: { "content-type": "application/json" } }));
            expect(response.status).toBe(413);
            expect(errorOf(response).code).toBe("payload-too-large");
            expect(reached).toHaveLength(0);
        });
    });

    describe("transfers of large files", () => {
        let relay: StubTransferRelay;

        beforeAll(async () => {
            relay = await StubTransferRelay.start();
        });

        afterAll(async () => {
            await relay.close();
        });

        /** Hands a transfer to the handler with the stand-in relay's dial; resolves with its ack once it has ended. */
        async function transfer(key: IApiKeyPair, method: string, path: string, headers: Record<string, string>, maxBytes: number = 64 * MIB): Promise<CloudTransferOpenAnswer> {
            let ack!: (answer: CloudTransferOpenAnswer) => void;
            const acked = new Promise<CloudTransferOpenAnswer>((resolve) => {
                ack = resolve;
            });
            const open = { id: randomBytes(16).toString("base64url"), method, path, headers: { authorization: bearerOf(key), ...headers }, maxBytes, maxSeconds: 600 };
            await handlerWith().handleTransfer(open, ack, relay.dial);
            return acked;
        }

        it("streams a multipart upload far above 1 MiB through the guard, the auth and the multipart parser, as the key's user", async () => {
            const file = randomBytes(3 * MIB + 11);
            const boundary = "herp-transfer-boundary";
            relay.nextBody = Buffer.concat([
                Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
                file,
                Buffer.from(`\r\n--${boundary}--\r\n`),
            ]);
            const answer = await transfer(paulaCloudKey, "POST", "/api/assets", {
                "content-type": `multipart/form-data; boundary=${boundary}`,
                "content-length": String(relay.nextBody.byteLength),
                "x-tenant": "upload-echo",
            });
            expect(answer).toMatchObject({ accepted: true });
            const sent = await relay.lastAnswer();
            expect(sent.head).toMatchObject({ type: "head", status: 200 });
            expect(JSON.parse(sent.body.toString("utf8"))).toEqual({ bytes: file.byteLength, sha256: createHash("sha256").update(file).digest("hex"), filename: "photo.jpg" });
            expect(reached.map((entry) => [entry.url, entry.userHid])).toEqual([["/api/assets", paula.hid]]);
            expect((await auditLines())[0]).toMatchObject({ method: "POST", path: "/api/assets", userHid: paula.hid, status: 200, outcome: "answered", bytesIn: relay.nextBody.byteLength });
        });

        it("streams an answer above 1 MiB back whole, where an envelope answers response-too-large", async () => {
            relay.nextBody = Buffer.alloc(0);
            await transfer(paulaCloudKey, "GET", "/api/assets/x/blob", { "x-tenant": "large" });
            const sent = await relay.lastAnswer();
            expect(sent.head).toMatchObject({ type: "head", status: 200, headers: { "content-type": "application/octet-stream" } });
            expect(sent.body.byteLength).toBe(MIB + 1);
            expect(sent.ended).toBe(true);
            expect((await auditLines())[0]).toMatchObject({ status: 200, outcome: "answered", bytesOut: MIB + 1 });
        });

        it("still refuses an administrator's key, in the head of the answer", async () => {
            relay.nextBody = Buffer.alloc(0);
            await transfer(admin.key, "GET", "/api/assets/x/blob", {});
            const sent = await relay.lastAnswer();
            expect(sent.head).toMatchObject({ type: "head", status: 403 });
            expect(JSON.parse(sent.body.toString("utf8")).code).toBe("forbidden");
            expect(reached).toHaveLength(0);
            expect((await auditLines())[0]).toMatchObject({ status: 403, outcome: "refused:forbidden" });
        });
    });

    describe("the entitlement", () => {
        let cloud: StubCloudApi;
        let service: CloudConnectService;
        let shiftMs: number;

        beforeAll(async () => {
            shiftMs = 0;
            const now = (): number => Date.now() + shiftMs;
            cloud = await StubCloudApi.start({ entitlementTtlSeconds: 60 });
            const store = CloudStateStore.getInstance();
            service = new CloudConnectService({
                store,
                identity: new CloudIdentityService({ store, keyPath: Path.join(root, "keys", "instance.pem"), warn: () => undefined }),
                anchor: { anchor: cloud.anchor(), problems: [] },
                version: () => "0.8.6",
                now,
                scheduler: new ManualScheduler(Date.now()),
                log: () => undefined,
            });
            await service.claim(newCode(), "herp live");
        });

        afterAll(async () => {
            service?.stop();
            await CloudStateStore.getInstance().update({ identity: null, pairing: null, entitlement: null, activeUsers: null, instanceUnknown: null });
            await cloud?.close();
        });

        it("serves consumers while the grant holds, and refuses them with subscription-required once its grace has run out", async () => {
            const handler = handlerWith({ entitlementState: async (): Promise<CloudConnectEntitlementState> => (await service.getEntitlement()).state });
            expect((await service.getEntitlement()).state).toBe("valid");
            expect((await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"), handler)).status).toBe(200);

            shiftMs = 61_000;
            scheduler.advance(60_000);
            expect((await service.getEntitlement()).state).toBe("expired");
            const refused = await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info"), handler);
            expect(refused.status).toBe(402);
            expect(errorOf(refused).code).toBe("subscription-required");

            // A central service's envelope is no consumer's: the control plane stays open.
            expect((await through(envelopeFor(paulaCloudKey, "GET", "/api/users/info", { via: "cloud.herp.app" }), handler)).status).toBe(200);
        });
    });

    describe("cloud access on the api key", () => {
        it("is off by default and the administrator's alone to turn on", async () => {
            // Off is anything but true: keys from before the field have none.
            expect((await storedValues("userApiKeys", apiKeyHid(paula.key))).cloudAccess).not.toBe(true);

            const ownCreate = await signedInject(app, paula.key, "POST", "/api/content/system/userApiKeys", { label: "mine", cloudAccess: true });
            expect(ownCreate.statusCode).toBe(400);
            const ownDefault = await signedInject(app, paula.key, "POST", "/api/content/system/userApiKeys", { label: "mine", cloudAccess: false });
            expect(ownDefault.statusCode).toBe(200);
            const ownHid = getHid(ownDefault.json<IValues>());
            expect((await storedValues("userApiKeys", ownHid)).cloudAccess).not.toBe(true);

            const ownUpdate = await signedInject(app, paula.key, "PUT", `/api/content/system/userApiKeys/${ownHid}`, { label: "renamed", cloudAccess: true });
            expect(ownUpdate.statusCode).toBe(200);
            const renamed = await storedValues("userApiKeys", ownHid);
            expect(renamed.label).toBe("renamed");
            expect(renamed.cloudAccess).not.toBe(true);
            const own = await signedInject(app, paula.key, "GET", `/api/content/system/userApiKeys/${ownHid}`);
            expect(own.json<IValues & { _can?: { readOnlyFields?: Array<string> } }>()._can?.readOnlyFields).toEqual(expect.arrayContaining(["cloudAccess"]));

            expect((await signedInject(app, admin.key, "PUT", `/api/content/system/userApiKeys/${ownHid}`, { cloudAccess: true })).statusCode).toBe(200);
            expect((await storedValues("userApiKeys", ownHid)).cloudAccess).toBe(true);
            const asAdmin = await signedInject(app, admin.key, "GET", `/api/content/system/userApiKeys/${ownHid}`);
            expect(asAdmin.json<IValues & { _can?: { readOnlyFields?: Array<string> } }>()._can?.readOnlyFields ?? []).not.toContain("cloudAccess");
        });
    });
});
