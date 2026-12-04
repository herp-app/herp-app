import { jest } from "@jest/globals";
import Mongoose from "mongoose";
import type { IValues } from "../fields/BaseCollection.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import EventLogService from "../eventLogs/EventLogService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import NotFoundError from "../systemLogMessages/NotFoundError.js";
import TenantService from "./TenantService.js";

/**
 * @file Specs of the TenantService: the default tenant (the oldest one) and the time zone of a
 * tenant. Both are read once and kept until a tenant is written (a content event on
 * system/tenants) or reset() runs, as the install does. A zone comes out in its canonical spelling.
 * A tenant without a valid zone, an unknown tenant and no tenant at all give undefined, and a
 * wrong hid never throws. A failed database read throws, also for a named tenant, so a caller never
 * takes a wrong zone for a missing one. Tenants are written past the resolver here, so no event
 * fires by itself.
 */

describe("TenantService", () => {

    const test = new TestSetup();
    const service = TenantService.getInstance();
    const creator = new HerpId("Content__system__users").toString();

    /** Writes a tenant record past the resolver (no content event) and gives its hid. */
    async function createTenant(name: string, timezone?: string): Promise<string> {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "tenants");
        const values: IValues = {
            _hid: new HerpId("Content__system__tenants").toString(),
            name,
            title: name,
            createdBy: creator,
            updatedBy: creator,
            createdAt: new Date(),
            updatedAt: new Date(),
        };
        if (timezone !== undefined) {
            values.timezone = timezone;
        }
        const created = await ContentService.getInstance().create(schema.build(values));
        // Keeps the createdAt of the next tenant apart, so the oldest is clear.
        await new Promise((resolve) => setTimeout(resolve, 5));
        return String(created._hid);
    }

    /** Writes the zone of a stored tenant straight into the database, past every event. */
    async function setStoredZone(hid: string, timezone: string): Promise<void> {
        const id = new Mongoose.Types.ObjectId(hid.split(".")[1]);
        await MongoAdapter.getInstance().getNativeDb().collection("system__tenants").updateOne({ _id: id }, { $set: { timezone } });
    }

    /** Announces a write of a tenant on the content bus, the way the ContentResolver does. */
    function announceTenantWrite(action: "create" | "update" | "delete"): void {
        EventLogService.getInstance().emit({ source: ["content", "system", "tenants"], action, name: `content:${action}` });
    }

    /**
     * Runs the check on a new service, as in a new process. The listener for tenant writes then
     * depends only on the calls of the check, not on calls of earlier tests.
     */
    async function withNewService(check: (fresh: TenantService) => Promise<void>): Promise<void> {
        const holder = TenantService as unknown as { instance?: TenantService };
        const shared = holder.instance;
        holder.instance = undefined;
        try {
            await check(TenantService.getInstance());
        } finally {
            holder.instance = shared;
        }
    }

    /** How often the tenants were read from the database. */
    function tenantReads(spy: ReturnType<typeof jest.spyOn>): number {
        return spy.mock.calls.filter((call) => call[0] === "system__tenants").length;
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
    });

    beforeEach(() => {
        service.reset();
    });

    afterEach(async () => {
        await test.afterEach();
        jest.restoreAllMocks();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("is a singleton", () => {
        expect(TenantService.getInstance()).toBe(service);
    });

    describe("getDefaultTenantId", () => {

        it("gives the oldest tenant", async () => {
            const berlin = await createTenant("berlin");
            await createTenant("tokyo");
            expect(await service.getDefaultTenantId()).toBe(berlin);
        });

        it("gives undefined before the install and does not keep that", async () => {
            expect(await service.getDefaultTenantId()).toBeUndefined();
            const berlin = await createTenant("berlin");
            expect(await service.getDefaultTenantId()).toBe(berlin);
        });

        it("reads the database once, also for calls at the same time", async () => {
            const berlin = await createTenant("berlin");
            const find = jest.spyOn(MongoAdapter.getInstance(), "findDocuments");
            const answers = await Promise.all([service.getDefaultTenantId(), service.getDefaultTenantId()]);
            expect(answers).toEqual([berlin, berlin]);
            expect(await service.getDefaultTenantId()).toBe(berlin);
            expect(tenantReads(find)).toBe(1);
        });

        it("reads again after a tenant is written", async () => {
            const berlin = await createTenant("berlin");
            const find = jest.spyOn(MongoAdapter.getInstance(), "findDocuments");
            expect(await service.getDefaultTenantId()).toBe(berlin);
            for (const action of ["create", "update", "delete"] as const) {
                announceTenantWrite(action);
                expect(await service.getDefaultTenantId()).toBe(berlin);
            }
            expect(tenantReads(find)).toBe(4);
        });

        it("does not keep a read that a tenant write overtook", async () => {
            const berlin = await createTenant("berlin");
            const pending = service.getDefaultTenantId();
            announceTenantWrite("update");
            expect(await pending).toBe(berlin);
            const find = jest.spyOn(MongoAdapter.getInstance(), "findDocuments");
            expect(await service.getDefaultTenantId()).toBe(berlin);
            expect(tenantReads(find)).toBe(1);
        });

        it("keeps a newer read when an older one, overtaken by a write, finds no tenant", async () => {
            const berlin = await createTenant("berlin");
            let finishOld: (docs: IValues[]) => void = () => undefined;
            const find = jest.spyOn(MongoAdapter.getInstance(), "findDocuments")
                .mockImplementationOnce(() => new Promise<IValues[]>((resolve) => { finishOld = resolve; }));
            const old = service.getDefaultTenantId();
            announceTenantWrite("create");
            expect(await service.getDefaultTenantId()).toBe(berlin);
            finishOld([]);
            expect(await old).toBeUndefined();
            expect(await service.getDefaultTenantId()).toBe(berlin);
            expect(tenantReads(find)).toBe(2);
        });

        it("reads again after a failed read", async () => {
            const berlin = await createTenant("berlin");
            jest.spyOn(MongoAdapter.getInstance(), "findDocuments").mockRejectedValueOnce(new Error("database down"));
            await expect(service.getDefaultTenantId()).rejects.toThrow("database down");
            expect(await service.getDefaultTenantId()).toBe(berlin);
        });

        it("forgets the default tenant on reset", async () => {
            const berlin = await createTenant("berlin");
            expect(await service.getDefaultTenantId()).toBe(berlin);
            await test.afterEach();
            expect(await service.getDefaultTenantId()).toBe(berlin);
            service.reset();
            expect(await service.getDefaultTenantId()).toBeUndefined();
        });
    });

    describe("getTimeZone", () => {

        it("gives the zone of the tenant", async () => {
            await createTenant("berlin", "Europe/Berlin");
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
        });

        it("keeps the tenants apart", async () => {
            const berlin = await createTenant("berlin", "Europe/Berlin");
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            const noZone = await createTenant("nozone");
            expect(await service.getTimeZone(noZone)).toBeUndefined();
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            expect(await service.getTimeZone(berlin)).toBe("Europe/Berlin");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
        });

        it("finds the tenant also by the id part of its hid", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            expect(await service.getTimeZone(tokyo.split(".")[1])).toBe("Asia/Tokyo");
        });

        it("gives the zone of the default tenant without a tenant", async () => {
            await createTenant("berlin", "Europe/Berlin");
            await createTenant("tokyo", "Asia/Tokyo");
            expect(await service.getTimeZone()).toBe("Europe/Berlin");
            expect(await service.getTimeZone("")).toBe("Europe/Berlin");
        });

        it("gives the zone in its canonical spelling", async () => {
            const tenant = await createTenant("lower", "Europe/Berlin");
            await setStoredZone(tenant, "europe/berlin");
            expect(await service.getTimeZone(tenant)).toBe("Europe/Berlin");
        });

        it("gives undefined when the tenant has no zone or an invalid one", async () => {
            await createTenant("berlin", "Europe/Berlin");
            const noZone = await createTenant("nozone");
            const invalid = await createTenant("invalid", "Europe/Berlin");
            const offset = await createTenant("offset", "Europe/Berlin");
            await setStoredZone(invalid, "Mars/Olympus");
            await setStoredZone(offset, "+01:00");
            expect(await service.getTimeZone(noZone)).toBeUndefined();
            expect(await service.getTimeZone(invalid)).toBeUndefined();
            expect(await service.getTimeZone(offset)).toBeUndefined();
        });

        it("gives undefined and does not throw for a tenant that is not there", async () => {
            await createTenant("berlin", "Europe/Berlin");
            await expect(service.getTimeZone("Content__system__tenants.6add8df6c23a17a953bb0999")).resolves.toBeUndefined();
            await expect(service.getTimeZone("not-a-hid")).resolves.toBeUndefined();
        });

        it("gives undefined when there is no tenant at all", async () => {
            expect(await service.getTimeZone()).toBeUndefined();
        });

        it("reads a tenant once, and again after a tenant is written or on reset", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            const read = jest.spyOn(MongoAdapter.getInstance(), "findDocumentById");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            expect(read).toHaveBeenCalledTimes(1);

            await setStoredZone(tokyo, "Europe/Berlin");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            announceTenantWrite("update");
            expect(await service.getTimeZone(tokyo)).toBe("Europe/Berlin");
            expect(read).toHaveBeenCalledTimes(2);

            await setStoredZone(tokyo, "America/New_York");
            service.reset();
            expect(await service.getTimeZone(tokyo)).toBe("America/New_York");
            expect(read).toHaveBeenCalledTimes(3);
        });

        it("keeps a newer read when an older one, overtaken by a write, finds no tenant", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            let failOld: (error: Error) => void = () => undefined;
            const read = jest.spyOn(MongoAdapter.getInstance(), "findDocumentById")
                .mockImplementationOnce(() => new Promise<IValues>((_resolve, reject) => { failOld = reject; }));
            const old = service.getTimeZone(tokyo);
            announceTenantWrite("update");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            failOld(new NotFoundError({ message: "not found" }));
            expect(await old).toBeUndefined();
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
            expect(read).toHaveBeenCalledTimes(2);
        });

        it("throws when the database read fails, and reads again next time", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            jest.spyOn(MongoAdapter.getInstance(), "findDocumentById").mockRejectedValueOnce(new Error("database down"));
            await expect(service.getTimeZone(tokyo)).rejects.toThrow("database down");
            expect(await service.getTimeZone(tokyo)).toBe("Asia/Tokyo");
        });

        it("reads again after a tenant write, also when the first call named a tenant", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            await withNewService(async (fresh) => {
                expect(await fresh.getTimeZone(tokyo)).toBe("Asia/Tokyo");
                await setStoredZone(tokyo, "Europe/Berlin");
                announceTenantWrite("update");
                expect(await fresh.getTimeZone(tokyo)).toBe("Europe/Berlin");
            });
        });

        it("keeps no answer for a tenant that is not there", async () => {
            const read = jest.spyOn(MongoAdapter.getInstance(), "findDocumentById");
            const unknown = "Content__system__tenants.6add8df6c23a17a953bb0999";
            expect(await service.getTimeZone(unknown)).toBeUndefined();
            expect(await service.getTimeZone(unknown)).toBeUndefined();
            expect(read).toHaveBeenCalledTimes(2);
        });
    });

    describe("getTenant", () => {

        it("gives the full hid and the zone, also for the id part", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            const noZone = await createTenant("nozone");
            expect(await service.getTenant(tokyo.split(".")[1])).toEqual({ hid: tokyo, timeZone: "Asia/Tokyo" });
            expect(await service.getTenant(noZone)).toEqual({ hid: noZone });
        });

        it("gives undefined for an empty or unknown hid", async () => {
            await expect(service.getTenant("")).resolves.toBeUndefined();
            await expect(service.getTenant("not-a-hid")).resolves.toBeUndefined();
            await expect(service.getTenant("Content__system__tenants.6add8df6c23a17a953bb0999")).resolves.toBeUndefined();
        });

        it("throws when the database read fails, and reads again next time", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            jest.spyOn(MongoAdapter.getInstance(), "findDocumentById").mockRejectedValueOnce(new Error("database down"));
            await expect(service.getTenant(tokyo)).rejects.toThrow("database down");
            expect(await service.getTenant(tokyo)).toEqual({ hid: tokyo, timeZone: "Asia/Tokyo" });
        });

        it("reads again after a tenant write, also when the first call was getTenant", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            await withNewService(async (fresh) => {
                expect(await fresh.getTenant(tokyo)).toEqual({ hid: tokyo, timeZone: "Asia/Tokyo" });
                await setStoredZone(tokyo, "Europe/Berlin");
                announceTenantWrite("update");
                expect(await fresh.getTenant(tokyo)).toEqual({ hid: tokyo, timeZone: "Europe/Berlin" });
            });
        });
    });
});
