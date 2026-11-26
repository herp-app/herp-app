import { jest } from "@jest/globals";
import type { FastifyInstance } from "fastify";
import type User from "../../../system/user/User.js";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import Fastify from "fastify";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import TenantResolver from "../../../resolvers/TenantResolver.js";
import { pluginTenant } from "../plugins/tenant.js";
import { routeUsers } from "./users.js";

/**
 * @file Specs of GET /api/users/info and the tenant it names. Next to the caller's own user it gives
 * the tenant of the request (the X-Tenant header, else the default tenant) with its time zone. So
 * the web knows the tenant zone also for a role that cannot read the tenant list. The route asks
 * the TenantResolver for it and reads no content itself. The routes run on
 * a bare Fastify with the real tenant plugin. A hook stands in for the auth plugin and puts a user
 * without any permission on the request.
 */

interface IInfoBody {
    user: IValues;
    tenant?: { _hid: string; timezone?: string };
}

describe("GET /api/users/info", () => {

    const test = new TestSetup();
    let fastify: FastifyInstance;
    let caller: User;
    let berlin: string;
    let tokyo: string;
    let noZone: string;
    let cleared: string;

    /** Creates a tenant as an administrator and gives its hid. */
    async function createTenant(name: string, timezone?: string | null): Promise<string> {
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

    /** Asks /users/info with the given X-Tenant header, or without one. */
    async function info(tenant?: string): Promise<IInfoBody> {
        const response = await fastify.inject({ method: "GET", url: "/api/users/info", headers: tenant === undefined ? {} : { "x-tenant": tenant } });
        expect(response.statusCode).toBe(200);
        return response.json<IInfoBody>();
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        // A role without any read right, also none on tenants.
        caller = test.createUser(ContentGenerator.users.user([]));

        fastify = Fastify({ logger: false });
        pluginTenant(fastify);
        fastify.addHook("onRequest", async (request) => {
            request.User = caller;
        });
        routeUsers(fastify);
        await fastify.ready();
    });

    beforeEach(async () => {
        TenantResolver.getInstance().resetCache();
        // The oldest tenant is the default one, so Berlin is created first.
        berlin = await createTenant("berlin", "Europe/Berlin");
        await new Promise((resolve) => setTimeout(resolve, 5));
        tokyo = await createTenant("tokyo", "Asia/Tokyo");
        noZone = await createTenant("nozone");
        cleared = await createTenant("cleared", null);
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    it("gives the tenant of the X-Tenant header with its zone, also to a role without tenant read", async () => {
        expect(await info(tokyo)).toMatchObject({ tenant: { _hid: tokyo, timezone: "Asia/Tokyo" } });
        expect(await info(berlin)).toMatchObject({ tenant: { _hid: berlin, timezone: "Europe/Berlin" } });
    });

    it("gives the default tenant without a header", async () => {
        expect((await info()).tenant).toEqual({ _hid: berlin, timezone: "Europe/Berlin" });
    });

    it("leaves the zone out when the tenant has none, also when it was cleared", async () => {
        expect((await info(noZone)).tenant).toEqual({ _hid: noZone });
        expect((await info(cleared)).tenant).toEqual({ _hid: cleared });
    });

    it("names the tenant by its full hid, also when the header gives only the id part", async () => {
        const idPart = tokyo.split(".")[1];
        expect((await info(idPart)).tenant).toEqual({ _hid: tokyo, timezone: "Asia/Tokyo" });
    });

    it("leaves the tenant out when the header names no tenant, and still gives the user", async () => {
        const unknown = "Content__system__tenants.6add8df6c23a17a953bb0999";
        const answers = [await info(unknown), await info("not-a-hid")];
        for (const body of answers) {
            expect(body).not.toHaveProperty("tenant");
            expect(String(body.user._hid)).toBe(String(caller._hid));
        }
    });

    it("leaves the tenant out before the install, when there is no tenant", async () => {
        await test.afterEach();
        TenantResolver.getInstance().resetCache();
        const body = await info();
        expect(body).not.toHaveProperty("tenant");
        expect(String(body.user._hid)).toBe(String(caller._hid));
    });

    it("asks the TenantResolver for the request tenant", async () => {
        const spy = jest.spyOn(TenantResolver.getInstance(), "getRequestTenant");
        try {
            expect((await info(tokyo)).tenant).toEqual({ _hid: tokyo, timezone: "Asia/Tokyo" });
            expect(spy).toHaveBeenCalledWith(tokyo);
        } finally {
            spy.mockRestore();
        }
    });

    it("still gives the own user without the password", async () => {
        const body = await info(tokyo);
        expect(String(body.user._hid)).toBe(String(caller._hid));
        expect(body.user).not.toHaveProperty("password");
        expect(Object.keys(body).sort()).toEqual(["tenant", "user"]);
    });
});
