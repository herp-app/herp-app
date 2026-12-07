import { jest } from "@jest/globals";
import Mongoose from "mongoose";
import type { IValues } from "../system/fields/BaseCollection.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ContentResolver from "./ContentResolver.js";
import TenantResolver from "./TenantResolver.js";
import TenantService from "../system/tenants/TenantService.js";
import MongoAdapter from "../adapters/MongoAdapter.js";

/**
 * @file Specs of the TenantResolver: the request tenant with its zone. A header that names no
 * tenant, or is no hid at all, gives undefined and never throws, so /users/info still answers.
 * The id part of a hid names the tenant too, and the answer carries the full hid. The zone comes in
 * canonical spelling. The default tenant and the cache reset come from the TenantService.
 */

describe("TenantResolver", () => {

    const test = new TestSetup();

    /** Creates a tenant as an administrator and gives its hid. */
    async function createTenant(name: string, timezone?: string): Promise<string> {
        const admin = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("System__identity", ["manage"]),
        ]));
        const content: IValues = { name, title: name };
        if (timezone !== undefined) {
            content.timezone = timezone;
        }
        const created = await ContentResolver.getInstance().createContent({ user: admin, bundle: "system", entity: "tenants", content });
        return String(created._hid);
    }

    /** Writes the zone of a stored tenant straight into the database, past every check and event. */
    async function setStoredZone(hid: string, timezone: string): Promise<void> {
        const id = new Mongoose.Types.ObjectId(hid.split(".")[1]);
        await MongoAdapter.getInstance().getNativeDb().collection("system__tenants").updateOne({ _id: id }, { $set: { timezone } });
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
    });

    beforeEach(() => {
        TenantResolver.getInstance().resetCache();
    });

    afterEach(async () => {
        await test.afterEach();
        jest.restoreAllMocks();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    describe("getRequestTenant", () => {

        it("gives the tenant with its zone", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            expect(await TenantResolver.getInstance().getRequestTenant(tokyo)).toEqual({ _hid: tokyo, timezone: "Asia/Tokyo" });
        });

        it("leaves the zone out when the tenant has none", async () => {
            const noZone = await createTenant("nozone");
            expect(await TenantResolver.getInstance().getRequestTenant(noZone)).toEqual({ _hid: noZone });
        });

        it("gives the zone in its canonical spelling and leaves out an invalid one", async () => {
            const lower = await createTenant("lower", "Europe/Berlin");
            const invalid = await createTenant("invalid", "Europe/Berlin");
            await setStoredZone(lower, "europe/berlin");
            await setStoredZone(invalid, "Mars/Olympus");
            expect(await TenantResolver.getInstance().getRequestTenant(lower)).toEqual({ _hid: lower, timezone: "Europe/Berlin" });
            expect(await TenantResolver.getInstance().getRequestTenant(invalid)).toEqual({ _hid: invalid });
        });

        it("names the tenant by its full hid when it gets only the id part", async () => {
            const tokyo = await createTenant("tokyo", "Asia/Tokyo");
            expect(await TenantResolver.getInstance().getRequestTenant(tokyo.split(".")[1])).toEqual({ _hid: tokyo, timezone: "Asia/Tokyo" });
        });

        it("gives undefined and does not throw when there is no tenant or it names none", async () => {
            await createTenant("tokyo", "Asia/Tokyo");
            const resolver = TenantResolver.getInstance();
            await expect(resolver.getRequestTenant(undefined)).resolves.toBeUndefined();
            await expect(resolver.getRequestTenant("")).resolves.toBeUndefined();
            await expect(resolver.getRequestTenant("Content__system__tenants.6add8df6c23a17a953bb0999")).resolves.toBeUndefined();
            await expect(resolver.getRequestTenant("not-a-hid")).resolves.toBeUndefined();
        });
    });

    describe("getDefaultTenantId", () => {

        it("gives the oldest tenant, and undefined before there is one", async () => {
            expect(await TenantResolver.getInstance().getDefaultTenantId()).toBeUndefined();
            const berlin = await createTenant("berlin", "Europe/Berlin");
            await new Promise((resolve) => setTimeout(resolve, 5));
            await createTenant("tokyo", "Asia/Tokyo");
            expect(await TenantResolver.getInstance().getDefaultTenantId()).toBe(berlin);
        });

        it("reads it from the TenantService", async () => {
            const spy = jest.spyOn(TenantService.getInstance(), "getDefaultTenantId").mockResolvedValue("Content__system__tenants.6add8df6c23a17a953bb0998");
            expect(await TenantResolver.getInstance().getDefaultTenantId()).toBe("Content__system__tenants.6add8df6c23a17a953bb0998");
            expect(spy).toHaveBeenCalledTimes(1);
        });
    });

    describe("resetCache", () => {

        it("resets the cache of the TenantService", () => {
            const spy = jest.spyOn(TenantService.getInstance(), "reset");
            TenantResolver.getInstance().resetCache();
            expect(spy).toHaveBeenCalledTimes(1);
        });
    });
});
