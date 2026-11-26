import type { FastifyInstance } from "fastify";
import type { IValues } from "../../../system/fields/BaseCollection.js";
import Fastify from "fastify";
import TestSetup from "../../../../test/TestSetup.js";
import ContentService from "../../../system/content/ContentService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import HerpId from "../../../system/utils/idProvider/IdProvider.js";
import TenantService from "../../../system/tenants/TenantService.js";
import { routeInstall } from "./install.js";

/**
 * @file Specs of POST /api/install and the tenant cache. The install writes the first tenant past
 * the content bus, so no content event drops the cached tenants. The route drops them by hand. A
 * cache that still holds a tenant of a wiped database then gives the new tenant and its zone.
 */

describe("POST /api/install", () => {

    const test = new TestSetup();
    let fastify: FastifyInstance;

    /** Writes a tenant past the resolver (no content event) and gives its hid. */
    async function createStaleTenant(): Promise<string> {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "tenants");
        const creator = new HerpId("Content__system__users").toString();
        const created = await ContentService.getInstance().create(schema.build({
            _hid: new HerpId("Content__system__tenants").toString(),
            name: "stale",
            title: "Stale",
            timezone: "Europe/Berlin",
            createdBy: creator,
            updatedBy: creator,
            createdAt: new Date(),
            updatedAt: new Date(),
        }));
        return String(created._hid);
    }

    /** The hids of all stored tenants. */
    async function storedTenants(): Promise<string[]> {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "tenants");
        const docs: IValues[] = await MongoAdapter.getInstance().findDocuments("system__tenants", schema);
        return docs.map((doc) => String(doc._hid));
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        fastify = Fastify({ logger: false });
        routeInstall(fastify);
        await fastify.ready();
    });

    beforeEach(() => {
        TenantService.getInstance().reset();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await fastify.close();
        await test.afterAll();
    });

    it("drops the cached tenants, so the new tenant is the default one", async () => {
        const service = TenantService.getInstance();
        const stale = await createStaleTenant();
        expect(await service.getDefaultTenantId()).toBe(stale);
        expect(await service.getTimeZone()).toBe("Europe/Berlin");
        // The database is wiped while the cache still holds the old tenant.
        await test.afterEach();

        const response = await fastify.inject({
            method: "POST",
            url: "/api/install",
            payload: {
                username: "admin",
                realName: "Admin",
                email: "admin@example.com",
                password: "Install-1234!",
                tenantTitle: "Tokyo",
                tenantTimezone: "Asia/Tokyo",
            },
        });
        expect(response.statusCode).toBe(200);

        const tenants = await storedTenants();
        expect(tenants).toHaveLength(1);
        expect(tenants[0]).not.toBe(stale);
        expect(await service.getDefaultTenantId()).toBe(tenants[0]);
        expect(await service.getTimeZone()).toBe("Asia/Tokyo");
    });
});
