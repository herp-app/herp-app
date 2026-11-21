import type { IDisplay } from "../system/displays/Display.js";
import ValidationError from "../system/schemas/ValidationError.js";
import DisplayResolver from "./DisplayResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import EntityService from "../system/entities/EntityService.js";
import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";
import DisplayService from "../system/displays/DisplayService.js";
import LayoutService from "../system/layout/LayoutService.js";
import { populateByLevel } from "../system/schemas/SchemaUtils.js";
import { allReferenceValuesToString } from "../system/utils/helper.js";
import _ from "lodash";
const { omit } = _;


describe("Test DisplayResolver", () => {

    const test = new TestSetup();

    let entity;
    let display;
    let userEntity;
    let bundle;
    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        test.addConfiguration(bundle);
        entity = ConfigurationGenerator.entities.entity({bundle});
        test.addConfiguration(entity);

        await test.beforeAll();

        display = ConfigurationGenerator.displays.user({bundle});
        test.configurations.push(display);

        await LayoutService.getInstance().init();
        await DisplayService.getInstance().init();

        userEntity = EntityService.getInstance().getEntityById(SystemConfigurationService.getInstance().getHid("entity", "system", "users"));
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
        expect(DisplayResolver.getInstance()).toBeInstanceOf(DisplayResolver);
    });

    describe("getDisplays", () => {

        it("should get all Displays with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const displaysList = await DisplayResolver.getInstance().getDisplays({user});
            expect(displaysList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Displays without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Display", ["read"], {type: "disallow"}),
            ]));
            expect.assertions(1);
            try {
                await DisplayResolver.getInstance().getDisplays({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });
    });


    describe("getDisplay by ID", () => {
        it("should get a Display with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Display", ["read"]),
                // Reading a display now also requires read on its entity's content.
                ContentGenerator.users.permission("Content", ["read"]),
            ]));
            const fetchedDisplay = await DisplayResolver.getInstance().getDisplayById(display._hid, user);
            expect(fetchedDisplay.name).toBe(display.name);
        });
    

        it("should get no Displays without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await DisplayResolver.getInstance().getDisplayById(display._hid, user);
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });


        it("should not get a not existing Display", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedDisplay = await DisplayResolver.getInstance().getDisplayById("Display.5e464570b8bb5fe826741c97", user);
            expect(fetchedDisplay).toBeUndefined;
        });
    });

    describe("createDisplay", () => {

        it("should create a Display", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newDisplay: IDisplay = {
                name: "my",
                label: "My Display",
                type: "display",
                bundle: bundle._hid.toString(),
                entity: entity._hid,
            };
    
            const createdDisplay = await DisplayResolver.getInstance().createDisplay(newDisplay, user);
            const populatedEntity = EntityService.getInstance().getEntityById(entity._hid);
            expect(allReferenceValuesToString(omit(createdDisplay, ["_hid"]))).toEqual({
                ...newDisplay, 
                bundle: bundle._hid.toString(), 
                entity: JSON.parse(JSON.stringify(await populateByLevel({data: populatedEntity, exclude: [["bundle"]]})))
            });
        });


        it("should create a partial Display with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("Entity", ["all"]),
                ContentGenerator.users.permission("Display", ["all"]),
                ContentGenerator.users.permission("Display", ["create"], {type: "disallow", fields: ["description"]}),
            ]));

            const newDisplay: IDisplay = {
                name: "my2",
                label: "My Display",
                type: "display",
                description: "my description witch should be cleared",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                entity: entity._hid,
                layouts: [],
            };
    
            const createdDisplay = await DisplayResolver.getInstance().createDisplay(newDisplay, user);
    
            expect(createdDisplay.name).toBe("my2");
            expect(createdDisplay.label).toBe("My Display");
            expect(createdDisplay.description).toBeUndefined();
        });
      
      
        it("should not create a display with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Display", ["all"]),
                ContentGenerator.users.permission("Display", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newDisplay: IDisplay = {
                name: "my",
                label: "My Display",
                type: "display",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                entity: entity._hid,
                layouts: [],
            };
    
            expect.assertions(1);

            try {
                await DisplayResolver.getInstance().createDisplay(newDisplay, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateDisplay", () => {

        it("should update a Display", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Display", ["all"]),
            ]));

            const newDisplay: Partial<IDisplay> = {
                name: "test",
                label: "My Display",
            };

            const updatedDisplay = await DisplayResolver.getInstance().updateDisplay(display._hid, newDisplay, user);

            expect(updatedDisplay.name).toEqual("user_display");
            expect(updatedDisplay.label).toEqual(newDisplay.label);
        });


        it("should update a partial Display with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Display", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Display", ["all"]),
            ]));

            const newDisplay: Partial<IDisplay> = {
                label: "My new Display",
                description: "my description",
            };
    
            const updatedDisplay = await DisplayResolver.getInstance().updateDisplay(display._hid, newDisplay, user);
            expect(updatedDisplay.label).toBe("My Display");
            expect(updatedDisplay.description).toBe("my description");
        });
      
      
        it("should update a display with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Display", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Display", ["all"]),
            ]));

            const newDisplay: IDisplay = {
                name: "my",
                label: "My new Display",
                type: "display",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                entity: entity._hid,
                layouts: [],
            };
    
            const updatedDisplay = await DisplayResolver.getInstance().updateDisplay(display._hid, newDisplay, user);
            expect(updatedDisplay.name).toBeUndefined();
            expect(updatedDisplay.label).toBe("My new Display");
        });
        
    });
    

});