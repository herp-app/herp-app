import { randomInt } from "node:crypto";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import nconf from "nconf";
import type { ICloudConnectEntitlement, ICloudConnectErrorBody, ICloudConnectStatus } from "herp-types";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { claimRequestProblems } from "../../../test/cloudContract.js";
import { StubCloudApi } from "../../../test/stubCloudApi.js";
import { ManualScheduler } from "../../../test/manualScheduler.js";
import { buildRestApp, createAccount, installViaRest, signedInject } from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import CloudResolver from "../../resolvers/CloudResolver.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import PermissionService from "../permissions/PermissionService.js";
import UserService from "../user/UserService.js";
import { countActiveUsers } from "./activeUsers.js";
import CloudConnectService from "./CloudConnectService.js";
import CloudIdentityService from "./CloudIdentityService.js";
import CloudStateStore from "./CloudStateStore.js";

/**
 * @file Cloud Connect's REST routes end to end: who may read and manage, the claim and disconnect
 * against a stub cloud-api, the tunnel switch's input, and no routes while the cloud is switched off.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/** A fresh pairing code: opaque to the core, which only trims it. */
function newCode(): string {
    return `pair-${randomInt(1_000_000_000)}`;
}

/**
 * Cloud Connect over REST: `/api/cloud/*` against the real REST stack and a stub cloud-api, which
 * answers what each case chooses and records what the core sent.
 *
 * The routes only call CloudResolver, which holds the two `System__cloud` permissions. `read` comes
 * with any `System` read grant; `manage` (pairing, disconnecting, reconnecting) only with an
 * administrator or an explicit `System__cloud: manage` grant that the same role does not deny —
 * a broad `System: all` does not carry it. Switched off, the routes do not exist.
 */
describe("Cloud Connect over REST", () => {

    const test = new TestSetup();
    const originalGetInstance = CloudConnectService.getInstance;
    let app: FastifyInstance;
    let cloud: StubCloudApi;
    let root: string;
    let keyPath: string;
    let service: CloudConnectService;

    let admin: IAccount;
    let plainUser: IAccount;
    let systemReader: IAccount;
    let systemAll: IAccount;
    let cloudManager: IAccount;
    let deniedManager: IAccount;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);
    const statusOf = (response: LightMyRequestResponse): ICloudConnectStatus => response.json<ICloudConnectStatus>();
    const refusalOf = (response: LightMyRequestResponse): ICloudConnectErrorBody => response.json<ICloudConnectErrorBody>();

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const role = await UserService.getInstance().createRole({ title, type: "custom", permissions }, admin.hid);
        return role._hid.toString();
    }

    async function pair(key: IApiKeyPair = admin.key): Promise<string> {
        const code = newCode();
        const response = await signed(key, "POST", "/api/cloud/claim", { code, label: "herp live" });
        expect(response.statusCode).toBe(200);
        return code;
    }

    beforeAll(async () => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "cloud-connect-e2e-"));
        nconf.set("cloud", { enabled: true, keyPath: Path.join(root, "keys", "instance.pem"), dataPath: Path.join(root, "data") });
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        // The permission catalogue as bootstrapSystem primes it.
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        CloudResolver.getInstance();

        cloud = await StubCloudApi.start();
        app = await buildRestApp();
        let userRoleHid: string;
        ({ admin, userRoleHid } = await installViaRest(app));

        plainUser = await createAccount("paula", [userRoleHid], admin.hid);
        systemReader = await createAccount("rita", [await createRole("System reader", [
            { label: "Read the system", type: "allow", schema: "System", actions: ["read"] },
        ])], admin.hid);
        systemAll = await createAccount("sam", [await createRole("System operator", [
            { label: "Everything System", type: "allow", schema: "System", actions: ["all"] },
        ])], admin.hid);
        cloudManager = await createAccount("carla", [await createRole("Cloud manager", [
            { label: "Pair, disconnect and reconnect herp Cloud", type: "allow", schema: "System__cloud", actions: ["manage"] },
        ])], admin.hid);
        deniedManager = await createAccount("dora", [await createRole("Cloud manager, denied", [
            { label: "Pair, disconnect and reconnect herp Cloud", type: "allow", schema: "System__cloud", actions: ["manage"] },
            { label: "Pair, disconnect and reconnect herp Cloud", type: "disallow", schema: "System__cloud", actions: ["manage"] },
        ])], admin.hid);
    });

    beforeEach(async () => {
        keyPath = Path.join(root, `keys-${randomInt(1_000_000)}`, "instance.pem");
        const store = CloudStateStore.getInstance();
        service = new CloudConnectService({
            store,
            identity: new CloudIdentityService({ store, keyPath, warn: () => undefined }),
            anchor: { anchor: cloud.anchor(), problems: [] },
            version: () => "0.8.6",
            scheduler: new ManualScheduler(Date.now()),
            log: () => undefined,
        });
        CloudConnectService.getInstance = () => service;
        cloud.reset();
    });

    afterEach(async () => {
        service.stop();
        await CloudStateStore.getInstance().update({ identity: null, pairing: null, entitlement: null, activeUsers: null, instanceUnknown: null });
    });

    afterAll(async () => {
        CloudConnectService.getInstance = originalGetInstance;
        nconf.set("cloud", undefined);
        await app?.close();
        await cloud?.close();
        await test.afterAll();
        Fs.rmSync(root, { recursive: true, force: true });
    });

    describe("permissions", () => {
        it("offers System__cloud read and manage in the catalogue", () => {
            const offered = PermissionService.getInstance().getPermissions()
                .filter((permission) => permission.schemaName === "System__cloud")
                .map((permission) => permission.actions.join(","));
            expect(offered.sort()).toEqual(["manage", "read"]);
        });

        it("lets an administrator read and manage", async () => {
            const response = await signed(admin.key, "GET", "/api/cloud/status");
            expect(response.statusCode).toBe(200);
            expect(statusOf(response)).toMatchObject({ available: true, canManage: true, identity: "none", entitlement: { state: "none" }, tunnel: { state: "idle" } });
        });

        it("refuses a user without a System grant", async () => {
            expect((await signed(plainUser.key, "GET", "/api/cloud/status")).statusCode).toBe(403);
            expect((await signed(plainUser.key, "GET", "/api/cloud/entitlements")).statusCode).toBe(403);
            expect((await signed(plainUser.key, "POST", "/api/cloud/claim", { code: newCode(), label: "herp live" })).statusCode).toBe(403);
        });

        it("lets a System reader read, but not manage", async () => {
            const status = await signed(systemReader.key, "GET", "/api/cloud/status");
            expect(status.statusCode).toBe(200);
            expect(statusOf(status).canManage).toBe(false);
            expect((await signed(systemReader.key, "GET", "/api/cloud/entitlements")).statusCode).toBe(200);
            expect((await signed(systemReader.key, "POST", "/api/cloud/claim", { code: newCode(), label: "herp live" })).statusCode).toBe(403);
            expect((await signed(systemReader.key, "DELETE", "/api/cloud/claim")).statusCode).toBe(403);
            expect((await signed(systemReader.key, "POST", "/api/cloud/reconnect")).statusCode).toBe(403);
            expect((await signed(systemReader.key, "PUT", "/api/cloud/tunnel", { enabled: false })).statusCode).toBe(403);
        });

        it("switches the tunnel only with a boolean", async () => {
            expect((await signed(admin.key, "PUT", "/api/cloud/tunnel", { enabled: "no" })).statusCode).toBe(400);
            expect((await signed(admin.key, "PUT", "/api/cloud/tunnel", {})).statusCode).toBe(400);
            const off = await signed(admin.key, "PUT", "/api/cloud/tunnel", { enabled: false });
            expect(off.statusCode).toBe(200);
            expect(statusOf(off).tunnel).toMatchObject({ enabled: false });
            expect(statusOf(await signed(admin.key, "PUT", "/api/cloud/tunnel", { enabled: true })).tunnel).toMatchObject({ enabled: true });
        });

        it("does not let System: all manage", async () => {
            const code = newCode();

            expect(statusOf(await signed(systemAll.key, "GET", "/api/cloud/status")).canManage).toBe(false);
            expect((await signed(systemAll.key, "POST", "/api/cloud/claim", { code, label: "herp live" })).statusCode).toBe(403);
            expect(cloud.requests).toHaveLength(0);
        });

        it("lets an explicit System__cloud manage grant read and manage", async () => {
            expect(statusOf(await signed(cloudManager.key, "GET", "/api/cloud/status")).canManage).toBe(true);
            await pair(cloudManager.key);
            expect((await signed(cloudManager.key, "DELETE", "/api/cloud/claim")).statusCode).toBe(200);
        });

        it("does not let a grant count that its own role denies", async () => {
            expect((await signed(deniedManager.key, "GET", "/api/cloud/status")).statusCode).toBe(403);
            expect((await signed(deniedManager.key, "POST", "/api/cloud/claim", { code: newCode(), label: "herp live" })).statusCode).toBe(403);
        });
    });

    describe("pairing", () => {
        it("claims with the trimmed code and label, and fetches the grant with the user count", async () => {
            const code = newCode();

            const response = await signed(admin.key, "POST", "/api/cloud/claim", { code: `  ${code} `, label: " herp live " });

            expect(response.statusCode).toBe(200);
            expect(statusOf(response)).toMatchObject({
                identity: "ready",
                pairing: { slug: "his-print", accountId: "acct_his", accountName: "HIS Print & Service", label: "herp live" },
                entitlement: { state: "valid", features: { relay: true, seats: 25 } },
                canManage: true,
            });
            const [claim] = cloud.requestsTo("claim");
            expect(claim.body).toMatchObject({ code, label: "herp live", protocol: 1 });
            expect(claimRequestProblems(claim.body)).toEqual([]);
            const counted = await countActiveUsers();
            expect(counted).toBeGreaterThanOrEqual(6);
            expect(cloud.requestsTo("entitlements").map((request) => request.url)).toEqual([`/v1/instances/me/entitlements?activeUsers=${counted}`]);
            expect(statusOf(response).activeUsers).toBe(counted);
        });

        it("answers the entitlement and a reconnect", async () => {
            await pair();

            const entitlement = await signed(systemReader.key, "GET", "/api/cloud/entitlements");
            expect(entitlement.json<ICloudConnectEntitlement>()).toMatchObject({ state: "valid", features: { relay: true, seats: 25 } });
            const reconnect = await signed(admin.key, "POST", "/api/cloud/reconnect");
            expect(reconnect.statusCode).toBe(200);
            expect(cloud.requestsTo("entitlements")).toHaveLength(2);
        });

        it("checks the code and the label before asking the cloud", async () => {
            const tooLong = await signed(admin.key, "POST", "/api/cloud/claim", { code: newCode(), label: "x".repeat(81) });
            const empty = await signed(admin.key, "POST", "/api/cloud/claim", { code: "   ", label: "herp live" });
            const missing = await signed(admin.key, "POST", "/api/cloud/claim", { code: newCode() });

            expect([tooLong.statusCode, empty.statusCode, missing.statusCode]).toEqual([400, 400, 400]);
            expect(refusalOf(tooLong)).toEqual({ code: "input-invalid", message: "The name of the instance needs 1 to 80 characters.", readableOnUi: false });
            expect(cloud.requests).toHaveLength(0);
        });

        it("answers the cloud's refusals with a code the card can show", async () => {
            cloud.answerNext("claim", { code: "pairing-code-invalid", message: "The pairing code is unknown, expired or used." });
            const unknown = await signed(admin.key, "POST", "/api/cloud/claim", { code: newCode(), label: "herp live" });
            expect(unknown.statusCode).toBe(400);
            expect(refusalOf(unknown)).toMatchObject({ code: "pairing-code-invalid", readableOnUi: false });

            const code = newCode();
            cloud.answerNext("claim", { code: "rate-limited", retryAfterSeconds: 42 });
            const limited = await signed(admin.key, "POST", "/api/cloud/claim", { code, label: "herp live" });
            expect(limited.statusCode).toBe(429);
            expect(limited.headers["retry-after"]).toBe("42");

            await pair();
            const twice = await signed(admin.key, "POST", "/api/cloud/claim", { code: newCode(), label: "herp live" });
            expect(twice.statusCode).toBe(409);
            expect(refusalOf(twice).code).toBe("already-paired");
        });
    });

    describe("disconnect", () => {
        it("disconnects in the cloud and forgets the pairing, keeping the instance id", async () => {
            await pair();
            const instanceId = statusOf(await signed(admin.key, "GET", "/api/cloud/status")).instanceId;

            const response = await signed(admin.key, "DELETE", "/api/cloud/claim");

            expect(response.statusCode).toBe(200);
            expect(statusOf(response)).toMatchObject({ instanceId, identity: "ready", entitlement: { state: "none" } });
            expect(statusOf(response).pairing).toBeUndefined();
            const [told] = cloud.requestsTo("disconnect");
            expect(told).toMatchObject({ method: "DELETE", status: 204 });
            expect(told.claims?.sub).toBe(instanceId);
        });

        it("forgets the pairing locally, without the cloud, when the key is missing", async () => {
            await pair();
            Fs.rmSync(keyPath);
            expect(statusOf(await signed(admin.key, "GET", "/api/cloud/status"))).toMatchObject({ identity: "key-missing", tunnel: { state: "stopped", reason: "identity" } });
            const calls = cloud.requests.length;

            const response = await signed(admin.key, "DELETE", "/api/cloud/claim");

            expect(response.statusCode).toBe(200);
            expect(statusOf(response).pairing).toBeUndefined();
            expect(cloud.requests).toHaveLength(calls);
        });

        it("refuses to disconnect what is not paired", async () => {
            const response = await signed(admin.key, "DELETE", "/api/cloud/claim");
            expect(response.statusCode).toBe(409);
            expect(refusalOf(response).code).toBe("not-paired");
        });
    });

    describe("switched off", () => {
        it("has no routes", async () => {
            nconf.set("cloud", { enabled: "off" });
            const off = await buildRestApp();
            try {
                for (const [method, url] of [["GET", "/api/cloud/status"], ["GET", "/api/cloud/entitlements"], ["POST", "/api/cloud/claim"], ["DELETE", "/api/cloud/claim"], ["POST", "/api/cloud/reconnect"], ["PUT", "/api/cloud/tunnel"]] as Array<[Method, string]>) {
                    const body = method === "POST" ? { code: newCode(), label: "herp live" } : method === "PUT" ? { enabled: false } : undefined;
                    const response = await signedInject(off, admin.key, method, url, body);
                    expect([method, url, response.statusCode]).toEqual([method, url, 404]);
                }
                expect(off.hasRoute({ method: "GET", url: "/api/cloud/status" })).toBe(false);
                expect(app.hasRoute({ method: "GET", url: "/api/cloud/status" })).toBe(true);
            } finally {
                await off.close();
                nconf.set("cloud", { enabled: true, keyPath: Path.join(root, "keys", "instance.pem"), dataPath: Path.join(root, "data") });
            }
        });
    });
});
