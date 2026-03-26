import LayoutService from "../system/layout/LayoutService.js";
import LayoutResolver from "./LayoutResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import PermissionError from "../system/permissions/PermissionError.js";


describe("Test LayoutResolver", () => {

    const test = new TestSetup();

    let layout;
    let layoutEmbedded;
    let bundle;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        layout = { ...ConfigurationGenerator.layouts.oneColumn(), name: "custom" };
        layoutEmbedded = ConfigurationGenerator.layouts.embedded();

        test.addConfiguration(bundle);
        test.addConfiguration(layout);
        test.addConfiguration(layoutEmbedded);
        await test.beforeAll();
        await LayoutService.getInstance().init();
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


    it('smoke test', () => {
        expect(LayoutResolver.getInstance()).toBeInstanceOf(LayoutResolver);
    });

    describe("getLayouts", () => {
        it("should get all Layouts with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const layoutsList = await LayoutResolver.getInstance().getLayouts({ user });
            expect(layoutsList.length).toBeGreaterThan(0);
        });

        it("should get no Layouts without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["read"], { type: "disallow" }),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayouts({ user });
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("getLayout by ID", () => {
        it("should get a Layout with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedLayout = await LayoutResolver.getInstance().getLayoutById(layout._hid.toString(), user);
            expect(fetchedLayout.name).toBe(layout.name);
        });

        it("should get no Layouts without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__users", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayoutById(layout._hid.toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it("should not get a not existing Layout", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedLayout = await LayoutResolver.getInstance().getLayoutById("Layout.5e464570b8bb5fe826741c97", user);
            expect(fetchedLayout).toBeUndefined();
        });
    });

    describe("getLayoutEmbedded", () => {
        it("should get all LayoutEmbedded with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const list = await LayoutResolver.getInstance().getLayoutEmbedded({ user });
            expect(list.length).toBeGreaterThan(0);
        });

        it("should get no LayoutEmbedded without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["read"], { type: "disallow" }),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayoutEmbedded({ user });
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("getLayoutEmbedded by ID", () => {
        it("should get a LayoutEmbedded with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedLayout = await LayoutResolver.getInstance().getLayoutEmbeddedById(layoutEmbedded._hid.toString(), user);
            expect(fetchedLayout.name).toBe(layoutEmbedded.name);
        });

        it("should get no LayoutEmbedded without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__users", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayoutEmbeddedById(layoutEmbedded._hid.toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });

        it("should not get a not existing LayoutEmbedded", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedLayout = await LayoutResolver.getInstance().getLayoutEmbeddedById("LayoutEmbedded.5e464570b8bb5fe826741c97", user);
            expect(fetchedLayout).toBeUndefined();
        });
    });
});
