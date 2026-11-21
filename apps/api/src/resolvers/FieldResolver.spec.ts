import { jest } from '@jest/globals';
import type { IField } from "../system/fields/Field.js";
import ConfigurationDAO from "../system/configurations/ConfigurationDAO.js";
import ValidationError from "../system/schemas/ValidationError.js";
import FieldResolver from "./FieldResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import type { IMigrationOperation } from "herp-types";

/**
 * @file Tests of FieldResolver: reading, creating and updating field definitions under the user's
 * permissions, a list in an update replacing the stored list (down to the migration that writes
 * the yml), and the field types offered.
 */

describe("Test FieldResolver", () => {

    const test = new TestSetup();

    const bundle = ConfigurationGenerator.bundles.bundle();

    const fields: Array<IField> = [
        {
            _hid: "Field__string.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            type: "field",
            bundle: bundle._hid.toString(),
            fieldType: "string",
        }
    ];

    let fieldResolver;

    /** A type of a referenceMultiple as its definition stores it: `path` a dotted path. */
    type ReferenceType = { type: string; path?: string };
    const linkHid = "Field__referenceMultiple.6ae2df163c856894a469c5aa";
    const link = {
        _hid: linkHid,
        label: "Link",
        name: "link",
        type: "field",
        bundle: bundle._hid.toString(),
        fieldType: "referenceMultiple",
        references: [{ type: "Content__crm__customers", path: "name" }, { type: "Content__sales__orders" }] as Array<ReferenceType>,
    };

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(fields[0]);
        test.addConfiguration(link);
        
        test.spy(ConfigurationDAO.getInstance(), "set").mockImplementation(async item => {}); 
        await test.beforeAll();

        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({
            sendEvent: jest.fn(),
        }));

        fieldResolver = FieldResolver.getInstance();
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
        expect(FieldResolver.getInstance()).toBeInstanceOf(FieldResolver);
    });

    describe("getFields", () => {


        it("should get all Fields with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["read"]),
                ContentGenerator.users.permission("Bundle", ["all"]),
            ]));

            const fieldsList = await fieldResolver.getFields({user});
    
            expect(fieldsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Fields without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await fieldResolver.getFields({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
    
        });
    });


    describe("getField by ID", () => {
        it("should get a Field with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const field = await fieldResolver.getFieldById("Field__string.5e464570b8bb5fe826741c97", user);
            expect(field.name).toBe("test");
        });
    
        it("should get no Fields without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__user", ["read"]),
            ]));
    
            expect.assertions(1);
            try {
                await fieldResolver.getFieldById("Field__string.5e464570b8bb5fe826741c97", user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });
    });

    describe("createField", () => {
        // const fieldServiceMock = jest.spyOn(FieldService.getInstance(), "setField");

        it("should create a Field", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: IField = {
                _hid: "Field__string.60225da27a5b7d4bff0bf776",
                name: "my",
                label: "My Field",
                type: "field",
                description: "Its my own field",
                bundle: bundle._hid.toString(),
                fieldType: "string",
            };
    
            const field = await fieldResolver.createField(newField, user);
    
            expect(field).toStrictEqual(newField);
        });


        it("should create a partial Field with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: IField = {
                name: "my2",
                label: "My Field",
                type: "field",
                description: "my description witch should be cleared",
                bundle: bundle._hid.toString(),
                fieldType: "string",
            };
    
            const field = await fieldResolver.createField(newField, user);
    
            expect(field.name).toBe("my2");
            expect(field.label).toBe("My Field");
            expect(field.description).toBeUndefined();
        });
      
      
        it("should not create a field with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Field", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: IField = {
                name: "my",
                label: "My Field",
                type: "field",
                bundle: bundle._hid.toString(),
                fieldType: "string",
            };
    
            expect.assertions(1);

            try {
                await fieldResolver.createField(newField, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateField", () => {

        // Merged index by index onto the stored definition, `references` could never shrink or be
        // cleared ([A, B] + [B] stayed [B, B], B taking A's path; [A] + [] stayed [A]).
        describe("a list in the update", () => {
            const fieldEditor = () => test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            /** The `references` the last field-update migration writes into the field's yml. */
            const writtenReferences = (): unknown => {
                const calls = test.mocks.MigrationService.createAndApplyMigration.mock.calls as Array<[string, string, string, Array<IMigrationOperation>]>;
                const update = calls.filter(([, , description]) => description === "Update field link").at(-1);
                return update?.[3].find((operation) => operation.action === "ensureField")?.params.references;
            };

            afterEach(async () => {
                await fieldResolver.updateField(linkHid, { references: link.references }, fieldEditor());
            });

            it("replaces the stored list by a shorter one", async () => {
                const field = await fieldResolver.updateField(linkHid, { references: [{ type: "Content__sales__orders" }] }, fieldEditor());

                expect(field.references).toEqual([{ type: "Content__sales__orders" }]);
                expect(writtenReferences()).toEqual([{ type: "Content__sales__orders" }]);
            });

            it("takes the path of an item as sent", async () => {
                const field = await fieldResolver.updateField(linkHid, { references: [{ type: "Content__sales__orders", path: "number" }] }, fieldEditor());

                expect(field.references).toEqual([{ type: "Content__sales__orders", path: "number" }]);
                expect(writtenReferences()).toEqual([{ type: "Content__sales__orders", path: "number" }]);
            });

            it("empties it", async () => {
                const field = await fieldResolver.updateField(linkHid, { references: [] }, fieldEditor());

                expect(field.references).toEqual([]);
                expect(writtenReferences()).toEqual([]);
            });

            it("keeps the stored list when the update leaves it out", async () => {
                const field = await fieldResolver.updateField(linkHid, { label: "Record" }, fieldEditor());

                expect(field.label).toBe("Record");
                expect(field.references).toEqual(link.references);
            });
        });

        it("should update a Field", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: IField = {
                name: "test",
                label: "My Field",
                type: "field",
                bundle: bundle._hid.toString(),
                fieldType: "string",
            };

            const field = await fieldResolver.updateField("Field__string.5e464570b8bb5fe826741c97", newField, user);
    
            expect(field).toStrictEqual({
                _hid: "Field__string.5e464570b8bb5fe826741c97",
                ...newField
            });
        });


        it("should update a partial Field with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Field", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: Partial<IField> = {
                label: "My new Field",
                description: "my description",
            };
    
            const field = await fieldResolver.updateField("Field__string.5e464570b8bb5fe826741c97", newField, user);
            expect(field.name).toBe("test");
            expect(field.label).toBe("My Field");
            expect(field.description).toBe("my description");
        });
      
      
        it("should update a field with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["all"]),
                ContentGenerator.users.permission("Field", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Bundle", ["read"]),
            ]));

            const newField: IField = {
                name: "my",
                label: "My new Field",
                type: "field",
                bundle: bundle._hid.toString(),
                fieldType: "string",
            };
    
            const field = await fieldResolver.updateField("Field__string.5e464570b8bb5fe826741c97", newField, user);
            expect(field.name).toBeUndefined();
            expect(field.label).toBe("My new Field");
        });

    });


    describe("getFieldTypes", () => {

        it("should return field types with label and description", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["read"]),
            ]));

            const fieldTypes = await fieldResolver.getFieldTypes(user);

            expect(fieldTypes.length).toBeGreaterThan(0);

            for (const ft of fieldTypes) {
                expect(ft.fieldType).toBeDefined();
                expect(typeof ft.label).toBe("string");
                expect(ft.label.length).toBeGreaterThan(0);
                expect(typeof ft.description).toBe("string");
                expect(ft.description.length).toBeGreaterThan(0);
                expect(ft.schema).toBeDefined();
            }
        });

        it("should not include system-only field types", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["read"]),
            ]));

            const fieldTypes = await fieldResolver.getFieldTypes(user);
            const fieldTypeNames = fieldTypes.map(ft => ft.fieldType);

            expect(fieldTypeNames).not.toContain("keyValue");
            expect(fieldTypeNames).not.toContain("schema");
            expect(fieldTypeNames).not.toContain("unknown");
            expect(fieldTypeNames).not.toContain("hid");
        });

        it("should include common field types", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Field", ["read"]),
            ]));

            const fieldTypes = await fieldResolver.getFieldTypes(user);
            const fieldTypeNames = fieldTypes.map(ft => ft.fieldType);

            expect(fieldTypeNames).toContain("string");
            expect(fieldTypeNames).toContain("number");
            expect(fieldTypeNames).toContain("boolean");
            expect(fieldTypeNames).toContain("date");
            expect(fieldTypeNames).toContain("reference");
        });
    });

});