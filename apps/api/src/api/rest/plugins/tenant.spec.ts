import { jest } from "@jest/globals";
import type { FastifyInstance } from "fastify";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import Fastify from "fastify";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import TenantResolver from "../../../resolvers/TenantResolver.js";
import { pluginTenant } from "./tenant.js";

/**
 * @file Specs of the tenant plugin: which tenant a request works in. The X-Tenant header wins and
 * goes on the request as given (trimmed), also when it names no tenant, and it never throws. Without
 * a header the default tenant applies, the oldest one. It is looked up once and read again after a
 * tenant is written. Before the install there is no tenant and the request has none.
 */

describe("tenant plugin", () => {

    const test = new TestSetup();
    let fastify: FastifyInstance;

    /** Creates a tenant as an administrator and gives its hid. */
    async function createTenant(name: string): Promise<string> {
        const admin = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("System__identity", ["manage"]),
        ]));
        const content: IValues = { name, title: name };
        const created = await ContentResolver.getInstance().createContent({ user: admin, bundle: "system", entity: "tenants", content });
        return String(created._hid);
    }

    /** The tenant the plugin put on a request with the given X-Tenant header, or without one. */
    async function tenantOf(header?: string): Promise<string | null> {
        const response = await fastify.inject({ method: "GET", url: "/tenant", headers: header === undefined ? {} : { "x-tenant": header } });
        expect(response.statusCode).toBe(200);
        return response.json<{ tenant: string | null }>().tenant;
    }

    /** How often the default tenant was looked up in the database. */
    function tenantLookups(spy: ReturnType<typeof jest.spyOn>): number {
        return spy.mock.calls.filter((call) => call[0] === "system__tenants").length;
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        fastify = Fastify({ logger: false });
        pluginTenant(fastify);
        fastify.get("/tenant", async (request) => ({ tenant: request.tenant ?? null }));
        await fastify.ready();
    });

    beforeEach(() => {
        TenantResolver.getInstance().resetCache();
    });

    afterEach(async () => {
        await test.afterEach();
        jest.restoreAllMocks();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    it("takes the X-Tenant header as given, trimmed, also when it names no tenant", async () => {
        await createTenant("berlin");
        const unknown = "Content__system__tenants.6add8df6c23a17a953bb0999";
        expect(await tenantOf(unknown)).toBe(unknown);
        expect(await tenantOf("  not-a-hid  ")).toBe("not-a-hid");
    });

    it("gives the oldest tenant without a header, or with an empty one", async () => {
        const berlin = await createTenant("berlin");
        await new Promise((resolve) => setTimeout(resolve, 5));
        await createTenant("tokyo");
        expect(await tenantOf()).toBe(berlin);
        expect(await tenantOf("   ")).toBe(berlin);
    });

    it("gives no tenant before the install, and finds the first tenant once it exists", async () => {
        expect(await tenantOf()).toBeNull();
        const berlin = await createTenant("berlin");
        expect(await tenantOf()).toBe(berlin);
    });

    it("looks the default tenant up once, and again after a tenant is written", async () => {
        const berlin = await createTenant("berlin");
        const find = jest.spyOn(MongoAdapter.getInstance(), "findDocuments");
        expect(await tenantOf()).toBe(berlin);
        expect(await tenantOf()).toBe(berlin);
        expect(tenantLookups(find)).toBe(1);

        await createTenant("tokyo");
        expect(await tenantOf()).toBe(berlin);
        expect(tenantLookups(find)).toBe(2);
    });
});
