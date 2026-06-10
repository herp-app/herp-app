import type { IFieldWidget } from "../system/fieldWidgets/FieldWidget.js";
import ConfigurationDAO from "../system/configurations/ConfigurationDAO.js";
import ValidationError from "../system/schemas/ValidationError.js";
import FieldWidgetResolver from "./FieldWidgetResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import PermissionError from "../system/permissions/PermissionError.js";


describe("Test FieldWidgetResolver", () => {

    const bundle = ConfigurationGenerator.bundles.bundle();
    const field1 = ConfigurationGenerator.fields.fieldString();
    const widget1 = ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString());

    const test = new TestSetup();

    const fieldWidgetResolver = FieldWidgetResolver.getInstance();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(widget1);
        test.addConfiguration(field1);
        test.spy(ConfigurationDAO.getInstance(), "set").mockImplementation(async item => {}); 
        await test.beforeAll();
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
        expect(FieldWidgetResolver.getInstance()).toBeInstanceOf(FieldWidgetResolver);
    });

    describe("getFieldWidgets", () => {
        it("should get all FieldWidgets with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const fieldWidgetsList = await fieldWidgetResolver.getFieldWidgets({user});
    
           expect(fieldWidgetsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no FieldWidgets without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await fieldWidgetResolver.getFieldWidgets({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
    
        });
    });


    describe("getFieldWidget by ID", () => {
        it("should get a FieldWidget with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const fieldWidget = await fieldWidgetResolver.getFieldWidgetById(widget1["_hid"].toString(), user);
    
           expect(fieldWidget.name).toBe(widget1.name);
        });
    
        it("should get no FieldWidget without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));
    
            
            expect.assertions(1);
            try {
                await fieldWidgetResolver.getFieldWidgetById(widget1["_hid"].toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("createFieldWidget", () => {
        it("should create a FieldWidget", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["all"]),
            ]));

            const newFieldWidget: IFieldWidget = ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString());
    
            const fieldWidget = await fieldWidgetResolver.createFieldWidget(newFieldWidget, user);
    
            expect(fieldWidget.name).toBe(newFieldWidget.name);
            expect(fieldWidget.label).toBe(newFieldWidget.label);
            expect(fieldWidget.forField["_hid"]).toBe(newFieldWidget.forField);
        });


        it("should create a partial FieldWidget with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("FieldWidget", ["all"]),
            ]));

            const newFieldWidget: IFieldWidget = {
                ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
                name: "my2",
                label: "My FieldWidget",
                description: "My custom widget",
            };
    
            const fieldWidget = await fieldWidgetResolver.createFieldWidget(newFieldWidget, user);
    
           expect(fieldWidget.name).toBe("my2");
           expect(fieldWidget.label).toBe("My FieldWidget");
           expect(fieldWidget.description).toBeUndefined();
        });
      
      
        it("should not create a fieldWidget with a required fieldWidget without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newFieldWidget: IFieldWidget = {
                ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
                name: "my",
                label: "My FieldWidget",
                type: "fieldWidget",
                bundle: bundle._hid.toString(),
                fieldWidgetType: "string",
            };
    
            expect.assertions(1);

            try {
                await fieldWidgetResolver.createFieldWidget(newFieldWidget, user);
            } catch (e) {
                expect(e).toBeInstanceOf(ValidationError);
            }
        });
        
    });



    describe("updateFieldWidget", () => {

        it("should update a FieldWidget", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Field", ["read"]),
                ContentGenerator.users.permission("FieldWidget", ["all"]),
            ]));

            let newFieldWidget: IFieldWidget = {
                ...widget1,
                name: "test",
                label: "My FieldWidget",
                type: "fieldWidget",
                bundle: "myFieldWidget",
            };
            
            const fieldWidget = await fieldWidgetResolver.updateFieldWidget(widget1["_hid"].toString(), newFieldWidget, user);
    
            expect(fieldWidget.name).toBe(widget1.name); // is protected
            expect(fieldWidget.label).toBe("My FieldWidget");
            expect(fieldWidget.bundle.toString()).toBe(widget1.bundle);
        });


        it("should update a partial FieldWidget with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["update"], {type: "disallow", fields: ["label"]}),
            ]));

            const newFieldWidget: Partial<IFieldWidget> = {
                label: "My new FieldWidget",
                description: "my description",
            };
    
            const fieldWidget = await fieldWidgetResolver.updateFieldWidget(widget1["_hid"].toString(), newFieldWidget, user);
           expect(fieldWidget.label).toBe("My FieldWidget");
           expect(fieldWidget.description).toBe("my description");
        });
      
      
        it("should update a fieldWidget with a required fieldWidget without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newFieldWidget: IFieldWidget = {
                ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
                name: "my",
                label: "My new FieldWidget",
                type: "fieldWidget",
                bundle: bundle._hid.toString(),
            };
    
            const fieldWidget = await fieldWidgetResolver.updateFieldWidget(widget1["_hid"].toString(), newFieldWidget, user);
            expect(fieldWidget.name).toBeUndefined();
            expect(fieldWidget.label).toBe("My new FieldWidget");
        });
        
    });
    

    describe("getFieldWidgetTypes", () => {
        it("should get all FieldWidgetTypess with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const fieldWidgetsList = await fieldWidgetResolver.getFieldWidgetTypes({user});
    
           expect(fieldWidgetsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no FieldWidgetTypes without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await fieldWidgetResolver.getFieldWidgetTypes({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
    
        });
    });


    describe("systemOnly widgets", () => {
        const SYSTEM_ONLY_TYPE = "FieldWidgetType.6a27e00200000000000000d1"; // stringFieldSelector

        it("excludes system-only widgets from the chooser list", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const list = await fieldWidgetResolver.getFieldWidgetTypes({ user });
            expect(list.data.some((w) => w._hid?.toString() === SYSTEM_ONLY_TYPE)).toBe(false);
        });

        it("still returns a system-only widget by id (for admin rendering)", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const type = await fieldWidgetResolver.getFieldWidgetTypeById(SYSTEM_ONLY_TYPE, user);
            expect(type.systemOnly).toBe(true);
        });

        it("rejects assigning a system-only widget via the API", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("FieldWidget", ["all"]),
            ]));

            const newFieldWidget: IFieldWidget = {
                ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
                name: "sneaky",
                widgetType: SYSTEM_ONLY_TYPE,
            };

            await expect(
                fieldWidgetResolver.createFieldWidget(newFieldWidget, user, "rest-api"),
            ).rejects.toBeInstanceOf(ValidationError);
        });
    });


    describe("getFieldWidgetType by ID", () => {
        it("should get a FieldWidgetType with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("FieldWidget", ["read"]),
            ]));

            const fieldWidget = await fieldWidgetResolver.getFieldWidgetTypeById("FieldWidgetType.61b9e2a62bc24cb4aa9440e7", user);
    
           expect(fieldWidget.name).toBe("multiLine");
        });
    
    
        it("should get no FieldWidgets without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));
    
            expect.assertions(1);
            try {
                await fieldWidgetResolver.getFieldWidgetTypeById("FieldWidgetType.61b9e2a62bc24cb4aa9440e7", user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

});