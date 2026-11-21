import { jest } from '@jest/globals';
import type { IForm } from "../system/forms/Form.js";
import ValidationError from "../system/schemas/ValidationError.js";
import PermissionError from "../system/permissions/PermissionError.js";
import FormResolver from "./FormResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import EntityService from "../system/entities/EntityService.js";
import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import { allReferenceValuesToString } from "../system/utils/helper.js";
import SocketService from "../api/websocket/SocketService.js";

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

describe("Test FormResolver", () => {

    const test = new TestSetup();

    let entity;
    let form;
    let layout;
    let userEntity;
    let bundle;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        entity = ConfigurationGenerator.entities.entity();
        test.addConfiguration(bundle);
        test.addConfiguration(entity);
        // Own name: a generated layout with a system layout's name would replace that one and keep its hid.
        layout = { ...ConfigurationGenerator.layouts.oneColumn(), name: "form_resolver_spec" };
        test.addConfiguration(layout);

        await test.beforeAll();

        form = ConfigurationGenerator.forms.user();
        test.configurations.push(form);

        await LayoutService.getInstance().init();
        await FormService.getInstance().init();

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
        expect(FormResolver.getInstance()).toBeInstanceOf(FormResolver);
    });

    describe("getForms", () => {

        it("should get all Forms with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const formsList = await FormResolver.getInstance().getForms({user});
            expect(formsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Forms without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__users", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await FormResolver.getInstance().getForms({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });
    });


    describe("getForm by ID", () => {
        it("should get a Form with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Form", ["read"]),
                // Reading a form now also requires a content right on its entity.
                ContentGenerator.users.permission("Content", ["read"]),
            ]));
            const fetchedForm = await FormResolver.getInstance().getFormById(form._hid, user);
            expect(fetchedForm.name).toBe(form.name);
        });

        it("forbids a Form whose entity the user has no content right on", async () => {
            // Generic Form:read but NO content permission on the form's entity —
            // the field structure must not be readable.
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Form", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await FormResolver.getInstance().getFormById(form._hid, user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    

        it("should get no Forms without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__users", ["read"]),
            ]));
            expect.assertions(1);
            try {
                await FormResolver.getInstance().getFormById(form._hid, user);
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });


        it("should not get a not existing Form", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedForm = await FormResolver.getInstance().getFormById("Form.5e464570b8bb5fe826741c97", user);
            expect(fetchedForm).toBeUndefined;
        });
    });

    describe("createForm", () => {

        it("should create a Form", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newForm: IForm = {
                name: "my",
                label: "My Form",
                type: "form",
                bundle: bundle._hid.toString(),
                entity: entity._hid,
            };
    
            let createdForm = await FormResolver.getInstance().createForm(newForm, user);
            delete createdForm._hid;
    
            expect(allReferenceValuesToString({...createdForm,  entity: entity._hid})).toStrictEqual(newForm);
            expect(Object.keys(createdForm.entity["fields"])).toEqual(Object.keys(entity.fields));

        });


        it("should create a partial Form with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Form", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Form", ["all"]),
            ]));

            const newForm: IForm = {
                name: "my2",
                label: "My Form",
                type: "form",
                description: "my description witch should be cleared",
                bundle: bundle._hid.toString(),
                entity: entity._hid,
                layouts: [],
            };
    
            const createdForm = await FormResolver.getInstance().createForm(newForm, user);
    
            expect(createdForm.name).toBe("my2");
            expect(createdForm.label).toBe("My Form");
            expect(createdForm.description).toBeUndefined();
        });
      
      
        it("should not create a form with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Form", ["all"]),
                ContentGenerator.users.permission("Form", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newForm: IForm = {
                name: "my",
                label: "My Form",
                type: "form",
                bundle: bundle._hid.toString(),
                entity: entity._hid,
                layouts: [],
            };
    
            expect.assertions(1);

            try {
                await FormResolver.getInstance().createForm(newForm, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateForm", () => {

        it("should update a Form", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newForm: Partial<IForm> = {
                label: "My Form",
                entity: entity._hid,
            };

            const updatedForm = await FormResolver.getInstance().updateForm(form._hid, newForm, user);
    
            expect(updatedForm.label).toEqual("My Form");
            expect(updatedForm.entity["_hid"]).toEqual(entity._hid);
            expect(Object.keys(updatedForm.entity["fields"])).toEqual(Object.keys(entity.fields));
        });


        it("a reordered slot mapping sent with `widget: null` loses the widget that sat at its index before", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fieldHids = Object.values(userEntity.fields).map((f) => (typeof f === "string" ? f : String((f as { _hid: unknown })._hid)));
            const [fieldA, fieldB] = fieldHids;
            const widget = "FieldWidget.60225da27a5b7d4bff0bf777";
            const slot = (fieldReference: string, w?: string | null) => ({
                slotId: "slot-main",
                element: { field: { fieldReference } },
                ...(w === undefined ? {} : { widget: w }),
            });

            await FormResolver.getInstance().updateForm(form._hid, { layouts: [{ layout: layout._hid, slots: [slot(fieldA, widget), slot(fieldB)] }] } as unknown as Partial<IForm>, user);
            // The designer moves B to the front and says "no widget" explicitly.
            const updated = await FormResolver.getInstance().updateForm(form._hid, { layouts: [{ layout: layout._hid, slots: [slot(fieldB, null), slot(fieldA, widget)] }] } as unknown as Partial<IForm>, user);
            const slots = updated.layouts[0].slots as unknown as Array<{ widget?: unknown; element: { field: { fieldReference: string | { _hid: unknown } } } }>;
            const hidOf = (value: unknown) => (typeof value === "string" ? value : String((value as { _hid: unknown })._hid));
            expect(hidOf(slots[0].element.field.fieldReference)).toBe(fieldB);
            expect(slots[0].widget).toBeUndefined();
            expect(hidOf(slots[1].widget)).toBe(widget);
        });

        it("should update a partial Form with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Form", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Form", ["all"]),
            ]));

            const newForm: Partial<IForm> = {
                label: "My new Form",
                description: "my description",
            };
    
            const updatedForm = await FormResolver.getInstance().updateForm(form._hid, newForm, user);
            expect(updatedForm.name).toBe("user_form");
            expect(updatedForm.label).toBe("My Form");
            expect(updatedForm.description).toBe("my description");
        });
      
      
        it("should update a form with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Form", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Form", ["all"]),
            ]));

            const newForm: IForm = {
                name: "my",
                label: "My new Form",
                type: "form",
                bundle: bundle._hid.toString(),
                entity: entity._hid,
                layouts: [],
            };
    
            const updatedForm = await FormResolver.getInstance().updateForm(form._hid, newForm, user);
            expect(updatedForm.name).toBeUndefined();
            expect(updatedForm.label).toBe("My new Form");
        });
        
    });
    

});