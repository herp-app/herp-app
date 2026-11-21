import { jest } from '@jest/globals';

import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import type { IValues } from "../fields/BaseCollection.js";
import PermissionService from "./PermissionService.js";

// @ts-ignore 
PermissionService.getInstance = jest.fn().mockImplementation(() => { return new PermissionService(); });

describe("PermissionService tests", () => {

    const test = new TestSetup();
    const content: IValues = {};

    beforeAll(async () => {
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


    it ("register a permission", () => {
        const ps = PermissionService.getInstance();

        ps.register(ps.schema.build({
            label: "Test Permission",
            type: "allow",
            schema: "Content",
            fields: ["bundle", "entity"],
            actions: ["all",  "read", "update", "delete", "create"],
        }));

        expect(ps.getPermissions()).toHaveLength(1);
    });

    it ("register a permission already exist", () => {
        const ps = PermissionService.getInstance();

        ps.register(ps.schema.build({
            label: "Test Permission",
            type: "allow",
            schema: "Content",
            fields: ["field1", "field2"],
            actions: ["all",  "read", "update", "delete", "create"],
        }));

        expect(ps.getPermissions()).toHaveLength(1);

        ps.register(ps.schema.build({
            label: "Test Permission",
            type: "allow",
            schema: "Content",
            fields: ["field1", "field2"],
            actions: ["all",  "read", "update", "delete", "create"],
        }));

        expect(ps.getPermissions()).toHaveLength(1);
    });

    it ("hands the subject on, so an own grant reaches the subject's records", () => {
        const ps = PermissionService.getInstance();
        const me = "Content__system__users.0000000000000000000000aa";
        const other = "Content__system__users.0000000000000000000000bb";
        const role = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__crm__notes", ["updateOwn"])]));
        const update = ps.schema.build(ContentGenerator.users.permission("Content__crm__notes", ["update"]));

        expect(ps.permission(update, [role], {userHid: me}).hasAccessStrict({_hid: "x", createdBy: me})).toBe(true);
        expect(ps.checkPermission(update, [role], {userHid: me}).getFilter()).toEqual({fields: {createdBy: {$eq: me}}});
        expect(() => ps.checkPermissionStrict(update, [role], {_hid: "x", createdBy: me}, {userHid: me})).not.toThrow();
        expect(() => ps.checkPermissionStrict(update, [role], {_hid: "x", createdBy: other}, {userHid: me})).toThrow();
        // Made for nobody, the own grant reaches no record.
        expect(() => ps.checkPermission(update, [role])).toThrow();
    });


    // describe("Test usePermission", () => {
    //     const ps = PermissionService.getInstance();

    //     let schema: ContentSchema;
    //     let contentSchema: Schema;
    //     let content: BaseCollection;

    //     beforeAll(async () => {
    //         schema = new ContentSchema({},  "system", "role");
    //         contentSchema = new Schema("BaseCollection").load({
    //             title: {
    //                 type: "field", 
    //                 name: "test",
    //                 bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
    //                 fieldType: "string",
    //                 label: "Title",
    //             },
    //             active: {
    //                 type: "field", 
    //                 name: "test",
    //                 bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
    //                 fieldType: "boolean",
    //                 label: "Active"
    //             },
    //             message: {
    //                 type: "field", 
    //                 name: "test",
    //                 bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
    //                 fieldType: "string",
    //                 label: "Title",
    //             }
    //         });
    //         content = contentSchema.build({
    //             title: "Hello World",
    //             active: true,
    //             message: "I am just born",
    //         });
    //     });

    //     it("should transform a BaseCollections Schema and IValues", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [
    //                 { id: "content:bundle.entity.active:!all" },
    //                 { id: "content:bundle:all" },
    //             ],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "content", chain: ["bundle", "entity"], actions: ["read"],
    //         });

    //         const result = ps.usePermissions(content, [role], permissionToCheck);

    //         expect(result.schema.getDefinition().active).toBeTruthy();
    //         expect(result.values).not.toHaveProperty("active");
    //     });
       
    //     it("should transform a Fields Schema and IValues", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [
    //                 { id: "field:string.label:!all" },
    //                 { id: "field::all" },
    //             ],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "field", chain: ["string"], actions: ["read"],
    //         });

    //         const field = new FieldString({
    //             label: "MyField",
    //             type: "field", 
    //             name: "test",
    //             bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
    //             fieldType: "string",
    //         });

    //         const result = ps.usePermissions(field, [role], permissionToCheck);
    //         expect(result.values).not.toHaveProperty("label");
    //     });

    //     it("should transform a plain Schema", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [
    //                 { id: "field:string.label:!all" },
    //                 { id: "field::all" },
    //             ],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "field", chain: ["string"], actions: ["read"],
    //         });

    //         const bundleSchema = new BundleSchema();

    //         const result = ps.usePermissions(bundleSchema, [role], permissionToCheck);
    //         expect(result.getDefinition().label.forbidden).toBeTruthy();
    //     });


    //     it("should return undefined when no permission is granted", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "content", chain: [], actions: ["read"],
    //         });

    //         const result = ps.usePermissions(content, [role], permissionToCheck);
    //         expect(result).toBeUndefined();
    //     });


    //     it("should grant access when a permission with deeper chain is granting", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [{id: "content:test.title:read"}],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "content", chain: ["test"], actions: ["read"],
    //         });

    //         const result = ps.usePermissions(content, [role], permissionToCheck);
    //         expect(result.values).toEqual({title: 'Hello World'});
    //     });


    //     it("should return the same schema instance as given", () => {
    //         const role = new Role({
    //             title: "ManagerRole",
    //             permissions: [{id: "content:test.title:read"}],
    //             type: "custom",
    //         }, schema);

    //         const permissionToCheck = ps.schema.build({
    //             label: "", context: "content", chain: ["test"], actions: ["read"],
    //         });

    //         const bundleSchema = new BundleSchema();

    //         const result = ps.usePermissions(bundleSchema, [role], permissionToCheck);
    //         expect(result instanceof BundleSchema).toBeTruthy();
    //     });


    // });





    // it("should create a permission without a chain", () => {
    //     const permission = PermissionService.getInstance().createPermission({
    //         label: "Read Bundle",
    //         context: "bundle",
    //         chain: [],
    //         actions: ["read"]
    //     });

    //     expect(permission.label).toEqual("Read Bundle");
    //     expect(permission.schemaName).toEqual("bundle");
    //     expect(permission.fields).toEqual([]);
    //     expect(permission.actions).toEqual(["read"]);
    // });

    // it("should create a permission with a chain", () => {
    //     const permission = PermissionService.getInstance().createPermission({
    //         label: "Change Entity",
    //         context: "entity",
    //         chain: ["entityName"],
    //         actions: ["create", "update"]
    //     });

    //     expect(permission.label).toEqual("Change Entity");
    //     expect(permission.schemaName).toEqual("entity");
    //     expect(permission.fields).toEqual(["entityName"]);
    //     expect(permission.actions).toEqual(["create", "update"]);
    // });

    // it("should get a permission of a content schema to be used to check again user permission", async () => {
    //     const schema = new ContentSchema({field1: {
    //         type: "field", 
    //         name: "test",
    //         bundle: "Bundle.60225c7f7b6d3248e45a5f00", 
    //         fieldType: "string", 
    //         label: "field1"
    //     }}, "system", "entityTest");
        
    //     const permission = PermissionService.getInstance().createPermissionFromSchema(schema, ["read"]);
    //     expect(permission.schemaName).toEqual("content");
    //     expect(permission.actions).toEqual(["read"]);
    //     expect(permission.fields).toEqual(["system", "entityTest"]);
    // });

    // it("should get a permission of a entity schema to be used to check again user permission", async () => {
    //     const schema = new EntitySchema();

    //     const permission = PermissionService.getInstance().createPermissionFromSchema(schema, ["read"]);
    //     expect(permission.schemaName).toEqual("entity");
    //     expect(permission.actions).toEqual(["read"]);
    //     expect(permission.fields).toEqual([]);
    // });

});