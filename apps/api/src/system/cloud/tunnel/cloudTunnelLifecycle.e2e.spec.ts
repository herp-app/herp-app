import { randomInt } from "node:crypto";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import type { FastifyInstance } from "fastify";
import nconf from "nconf";
import type { ICloudConnectStatus } from "herp-core";
import type { SystemLogVariant } from "herp-types";
import { hidHex } from "herp-types";
import type { CloudInstanceId, ICloudResponse } from "herp-core/cloud";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, RolePermission } from "../../../../test/restHarness.js";
import TestSetup from "../../../../test/TestSetup.js";
import { instanceTokenProblems } from "../../../../test/cloudContract.js";
import { StubCloudApi } from "../../../../test/stubCloudApi.js";
import { StubRelay } from "../../../../test/stubRelay.js";
import type { StubRelayDelivery } from "../../../../test/stubRelay.js";
import { ManualScheduler } from "../../../../test/manualScheduler.js";
import { buildRestApp, createAccount, installViaRest, signedInject } from "../../../../test/restHarness.js";
import SocketService from "../../../api/websocket/SocketService.js";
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
import { systemCloudScheduler } from "../cloudScheduler.js";
import CloudStateStore from "../CloudStateStore.js";
import { cloudCodeHash } from "../cloudTokens.js";
import { CLOUD_TUNNEL_SERVICE_TIMING } from "./CloudTunnelService.js";
import type { ICloudTunnelTiming } from "./CloudTunnelService.js";

/**
 * @file End to end tests of the Cloud Connect tunnel from pairing to disconnect. A stub cloud api
 * and a stub relay answer, and the real REST stack serves the requests.
 */

// Content writes announce themselves on the websocket bus; no socket server of the core runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const HOUR = 60 * 60 * 1000;

/** A fresh pairing code: opaque to the core, which only trims it. */
function newCode(): string {
    return `pair-${randomInt(1_000_000_000)}`;
}

function responseOf(delivery: StubRelayDelivery): ICloudResponse {
    if ("response" in delivery) {
        return delivery.response;
    }
    throw new Error(`The request was not answered: ${delivery.reason}.`);
}

function jsonOf<T>(response: ICloudResponse): T {
    return JSON.parse(Buffer.from(response.body ?? new Uint8Array()).toString("utf8")) as T;
}

/** Waits for an asynchronous `condition`, a little at a time, and gives up after `timeoutMs` instead of hanging the run. */
async function eventually(condition: () => Promise<boolean> | boolean, what: string, timeoutMs: number = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await condition())) {
        if (Date.now() > deadline) {
            throw new Error(`Gave up waiting for ${what}.`);
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/**
 * Cloud Connect's tunnel from pairing to disconnect: the real service with its tunnel, the REST
 * stack its envelopes go into, and a stub cloud-api and a stub relay that answer what each case
 * scripts and record what the core sent. The relay's requests take the path a consumer's request
 * takes in production, and every answer the core gives is held against the public contract.
 *
 * Every timer of the service runs on a scheduler the specs advance by hand; the heartbeat is set far
 * apart here, because the tunnel's own spec covers it and a manual advance would time it out before
 * its answer could arrive.
 */
describe("Cloud Connect's tunnel, end to end", () => {

    const test = new TestSetup();
    const originalGetInstance = CloudConnectService.getInstance;
    let root: string;
    let app: FastifyInstance;
    let scheduler: ManualScheduler;
    let cloud: StubCloudApi;
    let relay: StubRelay;
    let audit: CloudAuditLog;
    let logs: Array<{ message: string; variant: SystemLogVariant }>;
    let service: CloudConnectService;

    let admin: IAccount;
    let paula: IAccount;
    let nina: IAccount;
    let paulaCloudKey: IApiKeyPair;
    let ninaCloudKey: IApiKeyPair;

    const bearerOf = (key: IApiKeyPair): string => `Bearer ${key.keyId}.${key.secret}`;

    /** The service on the manual scheduler, or on real timers with the tunnel timing given. */
    function create(realTimers?: Partial<ICloudTunnelTiming>): CloudConnectService {
        const store = CloudStateStore.getInstance();
        return new CloudConnectService({
            store,
            identity: new CloudIdentityService({ store, keyPath: Path.join(root, "keys", "instance.pem"), warn: () => undefined }),
            anchor: { anchor: cloud.anchor(relay.url), problems: [] },
            version: () => "0.8.6",
            ...(realTimers ? { scheduler: systemCloudScheduler, tunnelTiming: realTimers } : { now: scheduler.now, scheduler, tunnelTiming: { heartbeatIntervalMs: 24 * HOUR } }),
            random: () => 0.5,
            countActiveUsers: async () => 3,
            log: (message, variant) => logs.push({ message, variant }),
            audit,
            debugSetting: () => undefined,
        });
    }

    function use(next: CloudConnectService): void {
        service = next;
        CloudConnectService.getInstance = () => service;
    }

    /** Pairs through `/api/cloud/claim` as the administrator; answers the instance id. */
    async function pair(): Promise<CloudInstanceId> {
        const code = newCode();
        const response = await signedInject(app, admin.key, "POST", "/api/cloud/claim", { code, label: "herp live" });
        expect(response.statusCode).toBe(200);
        return response.json<ICloudConnectStatus>().instanceId;
    }

    async function status(): Promise<ICloudConnectStatus> {
        return service.getStatus(true);
    }

    const online = (what: string = "the tunnel to come online"): Promise<void> => eventually(async () => (await status()).tunnel.state === "online", what);

    function get(key: IApiKeyPair, path: string, instanceId: CloudInstanceId): Promise<StubRelayDelivery> {
        return relay.request(instanceId, { method: "GET", path, headers: { authorization: bearerOf(key), accept: "application/json" } });
    }

    async function auditLines(): Promise<Array<ICloudAuditEntry>> {
        await audit.flush();
        const file = audit.fileFor(scheduler.now());
        return Fs.existsSync(file) ? Fs.readFileSync(file, "utf-8").trim().split("\n").map((line) => JSON.parse(line) as ICloudAuditEntry) : [];
    }

    /** A key the administrator issues for `owner` with cloud access; its secret is revealed once. */
    async function issueCloudKey(owner: string): Promise<IApiKeyPair> {
        const created = await signedInject(app, admin.key, "POST", "/api/content/system/userApiKeys", { label: `cloud ${owner}`, createdBy: owner, cloudAccess: true });
        expect(created.statusCode).toBe(200);
        const body = created.json<IValues>();
        return { keyId: hidHex(getHid(body)), secret: String(body.secret) };
    }

    beforeAll(async () => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "cloud-connect-lifecycle-"));
        nconf.set("cloud", { enabled: true, keyPath: Path.join(root, "keys", "instance.pem"), dataPath: Path.join(root, "data") });
        await test.enableMongoAdapter();
        await test.beforeAll();
        setSearchEngine(new InMemorySearchAdapter());
        // The permission catalogue as bootstrapSystem primes it.
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        CloudResolver.getInstance();

        app = await buildRestApp();
        let userRoleHid: string;
        ({ admin, userRoleHid } = await installViaRest(app));
        paula = await createAccount("paula", [userRoleHid], admin.hid);
        const nothing = await UserService.getInstance().createRole({ title: "Nothing", type: "custom", permissions: [] as Array<RolePermission> }, admin.hid);
        nina = await createAccount("nina", [nothing._hid.toString()], admin.hid);
        paulaCloudKey = await issueCloudKey(paula.hid);
        ninaCloudKey = await issueCloudKey(nina.hid);
    });

    beforeEach(async () => {
        scheduler = new ManualScheduler(Date.now());
        cloud = await StubCloudApi.start({ now: scheduler.now });
        relay = await StubRelay.start({ now: scheduler.now });
        logs = [];
        audit = new CloudAuditLog({ logDir: Path.join(root, `logs-${randomInt(1_000_000)}`), now: scheduler.now, retentionDays: () => 90, log: (message, variant) => logs.push({ message, variant }) });
        use(create());
    });

    afterEach(async () => {
        const stopped = service.stop();
        scheduler.advance(CLOUD_TUNNEL_SERVICE_TIMING.closeTimeoutMs);
        await stopped;
        const contractProblems = [...relay.contractProblems];
        await relay.close();
        await cloud.close();
        // Every spec pairs a fresh instance: a new key under a new id.
        await CloudStateStore.getInstance().update({ identity: null, pairing: null, entitlement: null, activeUsers: null, instanceUnknown: null });
        Fs.rmSync(Path.join(root, "keys"), { recursive: true, force: true });
        // Whatever a case did, the core sent the relay nothing outside the contract.
        expect(contractProblems).toEqual([]);
    });

    afterAll(async () => {
        CloudConnectService.getInstance = originalGetInstance;
        nconf.set("cloud", undefined);
        await app?.close();
        await test.afterAll();
        Fs.rmSync(root, { recursive: true, force: true });
    });

    it("stays dormant until paired, and never dials from an update candidate", async () => {
        await service.start(app);
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(relay.handshakes).toHaveLength(0);
        expect(cloud.requests).toHaveLength(0);
        expect((await signedInject(app, admin.key, "GET", "/api/cloud/status")).json<ICloudConnectStatus>().tunnel).toMatchObject({ state: "idle" });
        expect(scheduler.pendingDelays()).toEqual([]);

        const instanceId = await pair();
        await online();
        await service.stop();
        expect(relay.disconnects).toEqual([expect.objectContaining({ instanceId, reason: "client namespace disconnect" })]);

        process.env.HERP_BOOT_MODE = "update-candidate";
        try {
            use(create());
            await service.start(app);
            await new Promise((resolve) => setTimeout(resolve, 100));
            expect(relay.handshakes).toHaveLength(1);
        } finally {
            delete process.env.HERP_BOOT_MODE;
        }
    });

    it("pairs, connects, and carries requests through the REST stack: 200, 403 and 401", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        const [handshake] = relay.accepted();
        expect(handshake.claims).toMatchObject({ sub: instanceId, aud: "relay", ver: "0.8.6" });
        const { publicJwk } = (await CloudStateStore.getInstance().load()).identity;
        expect(instanceTokenProblems(handshake.token, { audience: "relay", publicJwk })).toEqual([]);
        const [claim] = cloud.requestsTo("claim");
        expect(instanceTokenProblems(claim.token, { audience: "api", publicJwk, codeHash: cloudCodeHash((claim.body as { code: string }).code) })).toEqual([]);
        expect(instanceTokenProblems(cloud.requestsTo("entitlements")[0].token, { audience: "api", publicJwk })).toEqual([]);
        expect(logs.map((log) => log.message)).toEqual([
            "Paired with herp Cloud: account HIS Print & Service, address his-print.",
            `Cloud Connect is connected to herp Cloud's relay (${relay.url}).`,
        ]);

        const served = responseOf(await get(paulaCloudKey, "/api/users/info", instanceId));
        expect(served.status).toBe(200);
        expect(getHid(jsonOf<{ user: IValues }>(served).user)).toBe(paula.hid);
        expect(responseOf(await get(ninaCloudKey, "/api/content/system/roles", instanceId)).status).toBe(403);
        expect(responseOf(await get({ keyId: paulaCloudKey.keyId, secret: "not-the-secret" }, "/api/users/info", instanceId)).status).toBe(401);
        expect((await auditLines()).map((line) => [line.status, line.userHid, line.outcome])).toEqual([
            [200, paula.hid, "answered"],
            [403, undefined, "answered"],
            [401, undefined, "answered"],
        ]);

        const shown = (await signedInject(app, admin.key, "GET", "/api/cloud/status")).json<ICloudConnectStatus>();
        expect(shown.tunnel).toMatchObject({ state: "online", inFlight: 0 });
        expect(shown.tunnel.reason).toBeUndefined();

        // The connect asks for the entitlement too, a minute after the claim's fetch at the earliest.
        expect(cloud.requestsTo("entitlements")).toHaveLength(1);
        scheduler.advance(60_000);
        await eventually(() => cloud.requestsTo("entitlements").length === 2, "the fetch after the connect");
    });

    it("notices a silent network loss on real timers, and reconnects once the network carries again", async () => {
        // Wide enough that a busy machine does not lose the restored tunnel again before the request.
        use(create({ heartbeatIntervalMs: 250, heartbeatTimeoutMs: 1_500, connectTimeoutMs: 2_000, closeTimeoutMs: 200 }));
        await service.start(app);
        const instanceId = await pair();
        await online();

        relay.blackhole();
        await eventually(async () => (await status()).tunnel.reason === "heartbeat-timeout", "the heartbeat to miss its answer", 10_000);
        const lost = (await status()).tunnel;
        expect(["backoff", "connecting"]).toContain(lost.state);

        relay.restore();
        await online("the tunnel to come back");
        expect(relay.accepted().length).toBeGreaterThanOrEqual(2);
        expect(responseOf(await get(paulaCloudKey, "/api/users/info", instanceId)).status).toBe(200);
    });

    it("fetches the entitlement when the relay pushes a change", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        // At once, although the claim fetched a moment ago: the push announces a change since.
        cloud.features = { relay: true, seats: 50 };
        expect(relay.entitlementChanged(instanceId)).toBe(true);
        await eventually(async () => (await service.getEntitlement()).features?.seats === 50, "the pushed change");
        expect(cloud.requestsTo("entitlements")).toHaveLength(2);

        // A further push waits ten seconds from the one before.
        cloud.features = { relay: true, seats: 60 };
        expect(relay.entitlementChanged(instanceId)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(cloud.requestsTo("entitlements")).toHaveLength(2);
        scheduler.advance(10_000);
        await eventually(async () => (await service.getEntitlement()).features?.seats === 60, "the second pushed change");
        expect(cloud.requestsTo("entitlements")).toHaveLength(3);
    });

    it("stops when the relay says herp Cloud no longer knows the instance, keeps the pairing, and comes back with the next grant", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        relay.closing(instanceId, relay.notice("instance-unknown", "The instance is no longer paired.", "never"));
        // The tunnel stops at the notice; the record of the answer is written to the store right after.
        await eventually(async () => {
            const shown = await status();
            return shown.tunnel.state === "stopped" && shown.problems.length > 0;
        }, "the tunnel to stop and the status to say why");
        const stopped = await status();
        expect(stopped).toMatchObject({ pairing: { slug: "his-print" }, tunnel: { reason: "instance-unknown" } });
        expect(stopped.problems).toEqual([expect.stringMatching(/^herp Cloud has not known this instance since/)]);
        expect((await CloudStateStore.getInstance().load()).instanceUnknown).toMatchObject({ count: 1 });

        // The operator reconnects, and herp Cloud knows the instance after all.
        expect((await signedInject(app, admin.key, "POST", "/api/cloud/reconnect")).statusCode).toBe(200);
        await online();
        expect(relay.accepted()).toHaveLength(2);
        expect((await CloudStateStore.getInstance().load()).instanceUnknown).toBeUndefined();
    });

    it("stops when herp Cloud revokes the instance, and comes back with the grant once it is reinstated", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        cloud.answerAlways("entitlements", { code: "instance-revoked" });
        relay.closing(instanceId, relay.notice("instance-revoked", "The instance is revoked.", "never"));
        await eventually(async () => (await status()).tunnel.state === "stopped", "the tunnel to stop");

        // The refreshes learn it as well, and keep the tunnel down.
        scheduler.advance(HOUR);
        await eventually(() => cloud.requestsTo("entitlements").filter((call) => call.code === "instance-revoked").length === 2, "the refused refreshes");
        await eventually(async () => (await service.getEntitlement()).state === "invalid", "the revoked entitlement");
        expect((await status()).tunnel).toMatchObject({ state: "stopped", reason: "instance-revoked" });
        expect(relay.handshakes).toHaveLength(1);
        // Said once in the system log, however often the refresh hears it.
        expect(logs.filter((log) => log.message.startsWith("herp Cloud revoked this instance"))).toHaveLength(1);

        cloud.answerAlways("entitlements", undefined);
        scheduler.advance(HOUR);
        await online("the tunnel to come back with the grant");
        expect(relay.accepted()).toHaveLength(2);
    });

    it("disconnects: the tunnel closes before herp Cloud is told, the relay's word meanwhile is ignored, and it is logged once", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        let closedBeforeTheAnswer = false;
        cloud.beforeAnswering("disconnect", async () => {
            // A disconnect closes the instance's tunnel before cloud-api answers: the core must have left already.
            await relay.waitFor(() => !relay.connected(instanceId), "the core to close its tunnel before herp Cloud answers", 2_000);
            closedBeforeTheAnswer = true;
            expect(relay.closing(instanceId, relay.notice("instance-unknown", "The instance was disconnected.", "never"))).toBe(false);
        });
        const response = await signedInject(app, admin.key, "DELETE", "/api/cloud/claim");

        expect(response.statusCode).toBe(200);
        expect(closedBeforeTheAnswer).toBe(true);
        expect(relay.disconnects).toEqual([expect.objectContaining({ instanceId, reason: "client namespace disconnect" })]);
        const shown = response.json<ICloudConnectStatus>();
        expect(shown.pairing).toBeUndefined();
        expect(shown.tunnel).toMatchObject({ state: "idle" });
        expect(logs.filter((log) => /^Disconnected from herp Cloud/.test(log.message))).toHaveLength(1);
        expect(logs.some((log) => /no longer knows/.test(log.message))).toBe(false);
        expect((await CloudStateStore.getInstance().load()).instanceUnknown).toBeUndefined();

        scheduler.advance(HOUR);
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(relay.handshakes).toHaveLength(1);
    });

    it("opens the tunnel again when herp Cloud cannot be told of the disconnect", async () => {
        await service.start(app);
        await pair();
        await online();

        cloud.answerNext("disconnect", { status: 503, code: "service-unavailable", retryAfterSeconds: 7 });
        const response = await signedInject(app, admin.key, "DELETE", "/api/cloud/claim");

        expect(response.statusCode).toBe(503);
        await online("the tunnel to open again");
        expect(relay.accepted()).toHaveLength(2);
        expect((await status()).pairing).toMatchObject({ slug: "his-print" });
    });

    it("dials again at the operator's word after a stop a grant does not lift", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        relay.closing(instanceId, relay.notice("protocol-unsupported", "This relay does not serve that protocol generation.", "never"));
        await eventually(async () => (await status()).tunnel.state === "stopped", "the tunnel to stop");
        scheduler.advance(60_000);
        await eventually(() => cloud.requestsTo("entitlements").length === 2, "the next grant");
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect((await status()).tunnel).toMatchObject({ state: "stopped", reason: "protocol-unsupported" });

        const reconnected = await signedInject(app, admin.key, "POST", "/api/cloud/reconnect");
        expect(reconnected.statusCode).toBe(200);
        await online();
        expect(relay.accepted()).toHaveLength(2);
    });

    it("closes the tunnel at the operator's switch, keeps it shut across a grant and a boot, and opens it again", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        const off = await signedInject(app, admin.key, "PUT", "/api/cloud/tunnel", { enabled: false });
        expect(off.statusCode).toBe(200);
        await relay.waitFor(() => !relay.connected(instanceId), "the core to close its tunnel", 2_000);
        expect((await status()).tunnel).toMatchObject({ enabled: false, state: "stopped", reason: "disabled" });
        expect((await status()).pairing).toBeDefined();

        const grants = cloud.requestsTo("entitlements").length;
        scheduler.advance(60 * 60 * 1000);
        await eventually(() => cloud.requestsTo("entitlements").length > grants, "the next grant");
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(relay.accepted()).toHaveLength(1);

        await service.stop();
        use(create());
        await service.start(app);
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(relay.accepted()).toHaveLength(1);
        expect((await status()).tunnel).toMatchObject({ enabled: false, reason: "disabled" });

        const on = await signedInject(app, admin.key, "PUT", "/api/cloud/tunnel", { enabled: true });
        expect(on.statusCode).toBe(200);
        await online();
        expect(relay.accepted()).toHaveLength(2);
        expect((await status()).tunnel).toMatchObject({ enabled: true, state: "online" });
    });

    it("takes up its pairing at boot, and closes its tunnel when it stops", async () => {
        await service.start(app);
        const instanceId = await pair();
        await online();

        await service.stop();
        expect((await status()).tunnel).toMatchObject({ state: "idle" });
        expect(relay.disconnects).toEqual([expect.objectContaining({ instanceId, reason: "client namespace disconnect" })]);

        use(create());
        await service.start(app);
        await online("the tunnel to come up at boot");
        expect(relay.accepted()).toHaveLength(2);
        expect(responseOf(await get(paulaCloudKey, "/api/users/info", instanceId)).status).toBe(200);
    });
});
