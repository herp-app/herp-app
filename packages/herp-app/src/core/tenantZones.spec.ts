import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import axios, { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import * as Fs from "fs";
import * as Os from "os";
import * as Path from "path";
import type { IAppManifestPermission, IListResponse, IValues } from "herp-types";
import { TENANT_HEADER } from "herp-types/utils";
import HerpConnect, { runInTenant } from "herp-connect";
import HerpApp, { AppTimeError } from "../index.js";
import { TENANT_ZONES_MAX_AGE_MS, TenantZones } from "./tenantZones.js";

/**
 * @file Specs of the tenant zones behind `app.time()`. The app loads all tenants with one GET and
 * keeps them about 10 minutes on a clock the spec injects. After that the old value answers at once
 * and the tenants load again in the background. Callers at the same time share one request. An
 * unknown tenant hid causes one reload, and when that reload fails its error is thrown. When a
 * reload fails the old value is served, and each outage is logged once.
 * The tenant is the one named, null is the default tenant, else the tenant of the work in progress,
 * else the default tenant (the oldest, the first row). Before the first request the manifest must
 * hold Content__system__tenants read. A 403 names that entry too. A tenant without a valid zone
 * gets FALLBACK_TIME_ZONE ("UTC"). The built-in "Clear Cache" task also clears the kept tenants.
 *
 * The http layer is mocked at axios, below the real connector, like in appSettings.spec.ts.
 */

const CONNECTION = { apiKey: "key", apiSecret: "secret", host: "http://localhost", port: 5050, routePrefix: "/api" };
const TENANTS_URL = "http://localhost:5050/api/content/system/tenants";

const DEFAULT_TENANT = "Content__system__tenants.6af9ae522142ce7a21c30001";
const TENANT_B = "Content__system__tenants.6af9ae522142ce7a21c30002";
const TENANT_NO_ZONE = "Content__system__tenants.6af9ae522142ce7a21c30003";
const TENANT_BAD_ZONE = "Content__system__tenants.6af9ae522142ce7a21c30004";
const TENANT_NEW = "Content__system__tenants.6af9ae522142ce7a21c30005";

const TENANTS: Array<IValues> = [
    { _hid: DEFAULT_TENANT, name: "main", timezone: "Europe/Berlin" },
    { _hid: TENANT_B, name: "b", timezone: "America/New_York" },
    { _hid: TENANT_NO_ZONE, name: "nozone" },
    { _hid: TENANT_BAD_ZONE, name: "badzone", timezone: "Mars/Olympus" },
];

const TENANTS_READ: Array<IAppManifestPermission> = [
    { label: "Tenants", type: "allow", schema: "Content__system__tenants", actions: ["read"] },
];

/** A list answer of the core as axios hands it over. */
function answer(data: Array<IValues>): AxiosResponse<IListResponse<IValues>> {
    return { data: { data, length: data.length }, status: 200, statusText: "OK", headers: {}, config: { headers: new AxiosHeaders() } };
}

/** A refusal of the core as axios throws it. */
function refusal(status: number, data: Record<string, unknown> = {}): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, undefined, {
        data, status, statusText: "", headers: {}, config,
    });
}

/** Waits until all pending promises are done, for example a load in the background. */
function settle(): Promise<void> {
    return new Promise((resolve) => { setImmediate(resolve); });
}

/** The error a promise rejects with. */
async function failureOf(promise: Promise<unknown>): Promise<AppTimeError> {
    const error = await promise.then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(AppTimeError);
    return error as AppTimeError;
}

describe("TenantZones", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;
    let warnSpy: jest.SpiedFunction<typeof console.warn>;
    let now: number;

    beforeEach(() => {
        getSpy = jest.spyOn(axios, "get");
        warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        now = Date.parse("2026-03-28T23:30:00Z");
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function createZones(permissions: Array<IAppManifestPermission> | undefined = TENANTS_READ, apiKey = CONNECTION.apiKey) {
        const connector = new HerpConnect({ ...CONNECTION, apiKey });
        return new TenantZones(connector, permissions, { now: () => now });
    }

    it("loads all tenants with one GET in the default tenant, past the connector cache", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        expect(await zones.zoneOf()).toEqual({ tenant: DEFAULT_TENANT, zone: "Europe/Berlin", source: "tenant" });
        expect(await zones.zoneOf(TENANT_B)).toEqual({ tenant: TENANT_B, zone: "America/New_York", source: "tenant" });

        expect(getSpy).toHaveBeenCalledTimes(1);
        const [url, options] = getSpy.mock.calls[0];
        expect(url).toBe(`${TENANTS_URL}?limit=500&sort=${encodeURIComponent(JSON.stringify({ createdAt: 1 }))}`);
        expect(options?.headers?.[TENANT_HEADER]).toBeUndefined();
    });

    it("lets callers at the same time share one request", async () => {
        let release: (value: AxiosResponse<IListResponse<IValues>>) => void = () => undefined;
        getSpy.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
        const zones = createZones();

        const all = Promise.all([zones.zoneOf(), zones.zoneOf(TENANT_B), zones.zoneOf(null)]);
        release(answer(TENANTS));

        expect((await all).map((entry) => entry.zone)).toEqual(["Europe/Berlin", "America/New_York", "Europe/Berlin"]);
        expect(getSpy).toHaveBeenCalledTimes(1);
    });

    it("takes the named tenant, null as the default tenant, else the tenant of the work, else the default", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        expect((await runInTenant(TENANT_B, () => zones.zoneOf())).zone).toBe("America/New_York");
        expect((await runInTenant(TENANT_B, () => zones.zoneOf(DEFAULT_TENANT))).zone).toBe("Europe/Berlin");
        expect((await runInTenant(TENANT_B, () => zones.zoneOf(null))).tenant).toBe(DEFAULT_TENANT);
        expect((await zones.zoneOf()).tenant).toBe(DEFAULT_TENANT);
        expect((await zones.zoneOf("")).tenant).toBe(DEFAULT_TENANT);
        expect(getSpy).toHaveBeenCalledTimes(1);
        // the list is read in the default tenant, also inside the work of tenant B
        expect(getSpy.mock.calls[0][1]?.headers?.[TENANT_HEADER]).toBeUndefined();
    });

    it("gives the fallback zone UTC for a tenant without a zone or with an invalid one", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        expect(await zones.zoneOf(TENANT_NO_ZONE)).toEqual({ tenant: TENANT_NO_ZONE, zone: "UTC", source: "fallback" });
        expect(await zones.zoneOf(TENANT_BAD_ZONE)).toEqual({ tenant: TENANT_BAD_ZONE, zone: "UTC", source: "fallback" });
        // logged once per tenant, not on every call
        await zones.zoneOf(TENANT_NO_ZONE);
        expect(warnSpy).toHaveBeenCalledTimes(2);
    });

    it("loads again in the background after 10 minutes on the clock, not before", async () => {
        getSpy
            .mockResolvedValueOnce(answer(TENANTS))
            .mockResolvedValueOnce(answer([{ _hid: DEFAULT_TENANT, timezone: "Asia/Tokyo" }]));
        const zones = createZones();
        const start = now;

        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        now = start + TENANT_ZONES_MAX_AGE_MS - 1;
        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        expect(getSpy).toHaveBeenCalledTimes(1);

        // the old value answers at once, the new one is there after the load
        now = start + TENANT_ZONES_MAX_AGE_MS;
        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        await settle();
        expect((await zones.zoneOf()).zone).toBe("Asia/Tokyo");
        expect(getSpy).toHaveBeenCalledTimes(2);
        expect(TENANT_ZONES_MAX_AGE_MS).toBe(10 * 60 * 1000);
    });

    it("does not wait for a reload that never answers when it has old zones", async () => {
        getSpy
            .mockResolvedValueOnce(answer(TENANTS))
            .mockReturnValueOnce(new Promise(() => undefined));
        const zones = createZones();

        await zones.zoneOf();
        now += TENANT_ZONES_MAX_AGE_MS;
        const zone = await Promise.race([
            zones.zoneOf().then((entry) => entry.zone),
            settle().then(() => "still waiting"),
        ]);
        expect(zone).toBe("Europe/Berlin");
        expect(getSpy).toHaveBeenCalledTimes(2);
    });

    it("serves the old value when a reload fails, tries again on the next call and logs each outage once", async () => {
        getSpy
            .mockResolvedValueOnce(answer(TENANTS))
            .mockRejectedValueOnce(refusal(503))
            .mockRejectedValueOnce(new AxiosError("connect ECONNREFUSED", "ECONNREFUSED"))
            .mockResolvedValueOnce(answer([{ _hid: DEFAULT_TENANT, timezone: "Asia/Tokyo" }]))
            .mockRejectedValueOnce(refusal(503));
        const zones = createZones();

        await zones.zoneOf();
        now += TENANT_ZONES_MAX_AGE_MS;
        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        await settle();
        expect((await zones.zoneOf(TENANT_B)).zone).toBe("America/New_York");
        await settle();
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        await settle();
        expect((await zones.zoneOf()).zone).toBe("Asia/Tokyo");
        expect(getSpy).toHaveBeenCalledTimes(4);

        // a new outage after the recovery is logged again
        now += TENANT_ZONES_MAX_AGE_MS;
        expect((await zones.zoneOf()).zone).toBe("Asia/Tokyo");
        await settle();
        expect(warnSpy).toHaveBeenCalledTimes(2);
        expect(getSpy).toHaveBeenCalledTimes(5);
    });

    it("throws the load error, not unknownTenant, when the reload for an unknown hid fails", async () => {
        getSpy
            .mockResolvedValueOnce(answer(TENANTS))
            .mockRejectedValueOnce(new AxiosError("connect ECONNREFUSED", "ECONNREFUSED"))
            .mockRejectedValueOnce(refusal(403))
            .mockRejectedValue(refusal(503));
        const zones = createZones();

        await zones.zoneOf();
        const unreachable = await failureOf(zones.zoneOf(TENANT_NEW));
        expect(unreachable.reason).toBe("failed");
        expect(unreachable.message).not.toContain("not in the list");
        expect((await failureOf(zones.zoneOf(TENANT_NEW))).reason).toBe("refused");

        // also when the zones are old
        now += TENANT_ZONES_MAX_AGE_MS;
        const expired = await failureOf(zones.zoneOf(TENANT_NEW));
        expect(expired.reason).toBe("failed");
        expect(expired.status).toBe(503);
        // the known tenants still get their old zone
        expect((await zones.zoneOf(TENANT_B)).zone).toBe("America/New_York");
    });

    it("loads once more for a tenant hid it does not know yet", async () => {
        getSpy
            .mockResolvedValueOnce(answer(TENANTS))
            .mockResolvedValueOnce(answer([...TENANTS, { _hid: TENANT_NEW, timezone: "Asia/Tokyo" }]));
        const zones = createZones();

        await zones.zoneOf();
        expect(await zones.zoneOf(TENANT_NEW)).toEqual({ tenant: TENANT_NEW, zone: "Asia/Tokyo", source: "tenant" });
        expect(getSpy).toHaveBeenCalledTimes(2);
    });

    it("fails with unknownTenant after one reload when the hid is still not there", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        await zones.zoneOf();
        const error = await failureOf(zones.zoneOf(TENANT_NEW));
        expect(error.reason).toBe("unknownTenant");
        expect(error.message).toContain(TENANT_NEW);
        expect(getSpy).toHaveBeenCalledTimes(2);
    });

    it("does not reload twice when the first load does not know the hid", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        expect((await failureOf(zones.zoneOf(TENANT_NEW))).reason).toBe("unknownTenant");
        expect(getSpy).toHaveBeenCalledTimes(1);
    });

    it("fails with unknownTenant when the core lists no tenant", async () => {
        getSpy.mockResolvedValue(answer([]));

        expect((await failureOf(createZones().zoneOf())).reason).toBe("unknownTenant");
    });

    it("checks the manifest before the first request and names the missing entry", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));

        for (const permissions of [undefined, [], [{ label: "Users", type: "allow", schema: "Content__system__users", actions: ["read"] }]] as Array<Array<IAppManifestPermission> | undefined>) {
            // built here, the helper would turn undefined into its default permissions
            const zones = new TenantZones(new HerpConnect(CONNECTION), permissions, { now: () => now });
            const error = await failureOf(zones.zoneOf());
            expect(error.reason).toBe("notDeclared");
            expect(error.message).toContain("Content__system__tenants");
            expect(error.message).toContain("read");
        }
        expect(getSpy).not.toHaveBeenCalled();
    });

    it("takes a grant on a parent schema or with all actions, but no disallow, no other action and no longer name", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const granted: Array<IAppManifestPermission> = [
            { label: "System", type: "allow", schema: "Content__system", actions: ["read"] },
            { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
            { label: "Tenants", type: "allow", schema: "Content__system__tenants", actions: ["update", "all"] },
        ];
        for (const permission of granted) {
            expect((await createZones([permission]).zoneOf()).zone).toBe("Europe/Berlin");
        }

        const refused: Array<IAppManifestPermission> = [
            { label: "Tenants", type: "disallow", schema: "Content__system__tenants", actions: ["read"] },
            { label: "Tenants", type: "allow", schema: "Content__system__tenants", actions: ["update"] },
            { label: "Other", type: "allow", schema: "Content__system__tenantsArchive", actions: ["read"] },
            { label: "Other", type: "allow", schema: "Content__sys", actions: ["read"] },
        ];
        for (const permission of refused) {
            expect((await failureOf(createZones([permission]).zoneOf())).reason).toBe("notDeclared");
        }
    });

    it("is refused on a 403 and names the manifest entry", async () => {
        getSpy.mockRejectedValueOnce(refusal(403, { message: "Forbidden" }));

        const error = await failureOf(createZones().zoneOf());
        expect(error.reason).toBe("refused");
        expect(error.status).toBe(403);
        expect(error.message).toContain("Content__system__tenants");
    });

    it("is notInstalled on a 401 and without credentials, without asking the core then", async () => {
        getSpy.mockRejectedValueOnce(refusal(401));
        const unknown = await failureOf(createZones().zoneOf());
        expect(unknown.reason).toBe("notInstalled");
        expect(unknown.status).toBe(401);

        getSpy.mockClear();
        expect((await failureOf(createZones(TENANTS_READ, "").zoneOf())).reason).toBe("notInstalled");
        expect(getSpy).not.toHaveBeenCalled();
    });

    it("fails on anything else and does not keep a failed first load", async () => {
        getSpy
            .mockRejectedValueOnce(refusal(503))
            .mockResolvedValueOnce(answer(TENANTS));
        const zones = createZones();

        const error = await failureOf(zones.zoneOf());
        expect(error.reason).toBe("failed");
        expect(error.status).toBe(503);
        expect((await zones.zoneOf()).zone).toBe("Europe/Berlin");
        expect(getSpy).toHaveBeenCalledTimes(2);
    });

    it("forgets the kept tenants and the logged fallbacks on clear()", async () => {
        getSpy.mockResolvedValue(answer(TENANTS));
        const zones = createZones();

        await zones.zoneOf(TENANT_NO_ZONE);
        await zones.zoneOf(TENANT_NO_ZONE);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        zones.clear();
        await zones.zoneOf(TENANT_NO_ZONE);
        expect(getSpy).toHaveBeenCalledTimes(2);
        expect(warnSpy).toHaveBeenCalledTimes(2);
    });
});

describe("HerpApp.time()", () => {

    const directories: Array<string> = [];

    beforeEach(() => {
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        for (const directory of directories.splice(0)) {
            Fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    function appFolder(permissions: Array<string>): string {
        const workdir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-app-time-"));
        directories.push(workdir);
        Fs.writeFileSync(Path.join(workdir, "manifest.yml"), [
            "name: clock",
            "label: Clock",
            "hid: App.6af9ae522142ce7a21c34433",
            "bundle: Bundle.6af9ae522142ce7a21c34434",
            "version: 1.0.0",
            ...permissions,
        ].join("\n"));
        return workdir;
    }

    function createApp(permissions: Array<string> = [
        "permissions:",
        "  - label: Tenants",
        "    type: allow",
        "    schema: Content__system__tenants",
        "    actions: [read]",
    ], cache = true): HerpApp {
        const app = new HerpApp({ workdir: appFolder(permissions), cache: { enabled: cache } });
        app.connector.config.apiKey = "key";
        app.connector.config.apiSecret = "secret";
        return app;
    }

    it("gives the bound time of the tenant, and the zone of the work's tenant inside runInTenant", async () => {
        const getSpy = jest.spyOn(axios, "get").mockResolvedValue(answer(TENANTS));
        const app = createApp();

        const time = await app.time();
        expect(time.zone).toBe("Europe/Berlin");
        expect(time.source).toBe("tenant");
        expect(time.toLocal("2026-03-28T23:30:00Z")).toBe("2026-03-29T00:30");

        expect((await runInTenant(TENANT_B, () => app.time())).zone).toBe("America/New_York");
        expect((await app.time(TENANT_B)).zone).toBe("America/New_York");
        expect((await runInTenant(TENANT_B, () => app.time(null))).zone).toBe("Europe/Berlin");
        const fallback = await app.time(TENANT_NO_ZONE);
        expect(fallback.zone).toBe("UTC");
        expect(fallback.source).toBe("fallback");
        expect(getSpy).toHaveBeenCalledTimes(1);
    });

    it("throws notDeclared without a request when the manifest lacks the entry", async () => {
        const getSpy = jest.spyOn(axios, "get").mockResolvedValue(answer(TENANTS));
        const app = createApp([]);

        const error = await failureOf(app.time());
        expect(error.reason).toBe("notDeclared");
        expect(error.message).toContain("Content__system__tenants");
        expect(getSpy).not.toHaveBeenCalled();
    });

    it("forgets the kept tenants when the Clear Cache task runs", async () => {
        const getSpy = jest.spyOn(axios, "get").mockResolvedValue(answer(TENANTS));
        const app = createApp();

        await app.time();
        await app.time();
        expect(getSpy).toHaveBeenCalledTimes(1);

        const started = await app.app.fastify.inject({ method: "POST", url: "/clear-cache" });
        expect(started.statusCode).toBe(201);

        await app.time();
        expect(getSpy).toHaveBeenCalledTimes(2);
    });
});
