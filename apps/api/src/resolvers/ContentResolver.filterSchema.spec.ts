import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import DynamicFilterSchemaService from "../system/filters/DynamicFilterSchemaService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ContentResolver from "./ContentResolver.js";
import type { SpyInstance } from "../../test/jestTypes.js";

/**
 * @file Specs of ContentResolver.getFilterSchema with a bundle hid or a bundle name in the route.
 * Both must act the same. The permission check, the content schema and the dynamic filter entries
 * all use the bundle name, so a role that grants read on one content type gets the filter schema
 * even when the web sends the bundle hid.
 */

describe("ContentResolver.getFilterSchema", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "shop" });
    const bundleHid = bundle._hid.toString();
    let aggregate: SpyInstance;
    let scoped: SpyInstance;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundleHid,
            name: "orders",
            fields: {
                title: ConfigurationGenerator.fields.fieldString(),
            },
        });
        await test.beforeAll();
        ContentResolver.getInstance();
        // Pass-through spies, cleared after each test and restored by the setup.
        aggregate = test.spy(DynamicFilterSchemaService.getInstance(), "getAggregateEntries");
        scoped = test.spy(DynamicFilterSchemaService.getInstance(), "getScopedEntries");
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** A user whose only grant is read on the content type shop/orders. */
    function ordersReader() {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__orders", ["read"]),
        ]));
    }

    it("gives the filter schema to a role with read on the type when the route carries the bundle name", async () => {
        const schema = await ContentResolver.getInstance().getFilterSchema({ user: ordersReader(), bundle: "shop", entity: "orders" });

        expect(schema).toHaveProperty("filters");
    });

    it("gives the filter schema to a role with read on the type when the route carries the bundle hid", async () => {
        const schema = await ContentResolver.getInstance().getFilterSchema({ user: ordersReader(), bundle: bundleHid, entity: "orders" });

        expect(schema).toHaveProperty("filters");
    });

    it("refuses a role without read on the type, with the bundle hid as with the name", async () => {
        const otherReader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__invoices", ["read"]),
        ]));

        await expect(ContentResolver.getInstance().getFilterSchema({ user: otherReader, bundle: "shop", entity: "orders" }))
            .rejects.toBeInstanceOf(PermissionError);
        await expect(ContentResolver.getInstance().getFilterSchema({ user: otherReader, bundle: bundleHid, entity: "orders" }))
            .rejects.toBeInstanceOf(PermissionError);
    });

    it("reads the cached aggregate entries under the bundle name when the route carries the bundle hid", async () => {
        const admin = test.createUser(ContentGenerator.users.user());

        await ContentResolver.getInstance().getFilterSchema({ user: admin, bundle: bundleHid, entity: "orders" });

        expect(aggregate).toHaveBeenCalledWith("shop", "orders");
    });

    it("reads the scoped entries under the bundle name when the route carries the bundle hid", async () => {
        const admin = test.createUser(ContentGenerator.users.user());
        const source = "Content__shop__products.6ace01dd72b3471f72538858";

        await ContentResolver.getInstance().getFilterSchema({ user: admin, bundle: bundleHid, entity: "orders", source });

        expect(scoped).toHaveBeenCalledWith(admin, "shop", "orders", source);
    });
});
