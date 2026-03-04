import type { ILayout } from "../system/layout/Layout.js";
import LayoutService from "../system/layout/LayoutService.js";
import ValidationError from "../system/schemas/ValidationError.js";
import LayoutResolver from "./LayoutResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import type { ILayoutEmbedded } from "../system/layout/embedded/LayoutEmbedded.js";
import { allReferenceValuesToString } from "../system/utils/helper.js";
import PermissionError from "../system/permissions/PermissionError.js";
import _ from "lodash";
const { omit } = _;


describe("Test LayoutResolver", () => {

    const test = new TestSetup();
    let layout: ILayout;
    let layoutEmbedded: ILayoutEmbedded;
    let bundle: IBundle;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        layout = {...ConfigurationGenerator.layouts.oneColumn(), name: "custom"};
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
            const layoutsList = await LayoutResolver.getInstance().getLayouts({user});
           expect(layoutsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Layouts without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["read"], {type: "disallow"}),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayouts({user});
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

    describe("createLayout", () => {

        it("should create a Layout", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Layout", ["all"]),
            ]));
            const newLayout: ILayout = ConfigurationGenerator.layouts.threeColumns();
            const createdLayout = await LayoutResolver.getInstance().createLayout(newLayout, user);
           expect(allReferenceValuesToString(omit(createdLayout, ["_hid"]))).toMatchObject(omit(newLayout, ["_hid"]));
        });


        it("should create a partial Layout with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Layout", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newLayout: ILayout = {
                ...ConfigurationGenerator.layouts.bricked(),
                name: "my2",
                label: "My Layout",
            };
    
            const createdLayout = await LayoutResolver.getInstance().createLayout(newLayout, user);
    
           expect(createdLayout.name).toBe("my2");
           expect(createdLayout.label).toBe("My Layout");
           expect(createdLayout.description).toBeUndefined();
        });
      
      
        it("should not create a layout with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["all"]),
                ContentGenerator.users.permission("Layout", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newLayout: ILayout = ConfigurationGenerator.layouts.threeColumns();
    
            expect.assertions(1);

            try {
                await LayoutResolver.getInstance().createLayout(newLayout, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateLayout", () => {

        it("should update a Layout", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newLayout: ILayout = {
                ...layout,
                name: "test",
                label: "My Layout",
                type: "layout",
                bundle: bundle._hid.toString(),
            };

            const updatedLayout = await LayoutResolver.getInstance().updateLayout(layout._hid.toString(), newLayout, user);
    
           expect(allReferenceValuesToString(updatedLayout)).toMatchObject({
               _hid: layout._hid,
               ...newLayout,
               bundle: "Bundle.60225c7f7b6d3248e45a5f00",
               name: "custom",
           });
        });


        it("should update a partial Layout with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Layout", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newLayout: Partial<ILayout> = {
                label: "My new Layout",
            };
    
            const updatedLayout = await LayoutResolver.getInstance().updateLayout(layout._hid.toString(), newLayout, user);
            expect(updatedLayout.name).toBe("custom");
            expect(updatedLayout.label).toBe("My Layout");
        });
      
      
        it("should update a layout with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Layout", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newLayout: ILayout = {
                ...layout,
                name: "my",
                label: "My new Layout",
                type: "layout",
                bundle: bundle._hid.toString(),
            };
    
            const updatedLayout = await LayoutResolver.getInstance().updateLayout(layout._hid.toString(), newLayout, user);
            expect(updatedLayout.name).toBeUndefined();
            expect(updatedLayout.label).toBe("My new Layout");
        });
        
    });
    
    describe("getLayoutEmbedded", () => {
        it("should get all LayoutEmbedded with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const list = await LayoutResolver.getInstance().getLayoutEmbedded({user});
           expect(list.length).toBeGreaterThan(0);
        });
    
    
        it("should get no LayoutEmbedded without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Layout", ["read"], {type: "disallow"}),
                ContentGenerator.users.permission("Bundle", ["read"]),
             ]));

            expect.assertions(1);
            try {
                await LayoutResolver.getInstance().getLayoutEmbedded({user});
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
            expect(fetchedLayout).toBeUndefined;
        });
    });

});