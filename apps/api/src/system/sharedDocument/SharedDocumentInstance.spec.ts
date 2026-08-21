import { jest } from '@jest/globals';
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import SharedDocumentInstance from "./SharedDocumentInstance.js";
import Schema from "../../system/schemas/Schema.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../../system/permissions/PermissionService.js";

const documentSchema = new Schema("Test").load({
    name: ConfigurationGenerator.fields.fieldString(),
    description: ConfigurationGenerator.fields.fieldString(),
    quantity: ConfigurationGenerator.fields.fieldNumber(),
});

const initialValues = {
    _hid: "test.6836de879d7c8de072947781",
    name: "Joe", 
    description: "rides on horses", 
    quantity: 11
};

describe("check", () => {

     const test = new TestSetup();

     const ps = PermissionService.getInstance();
     const permissionUpdate = ps.schema.build(ContentGenerator.users.permission("Test", ["update"]));
     const permissionRead = ps.schema.build(ContentGenerator.users.permission("Test", ["read"]));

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

    it("user joins document and get initial document", async () => {
        const sharedDocument = new SharedDocumentInstance("test", documentSchema);
        sharedDocument.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));

        const user1Doc = await sharedDocument.join(user1);

        expect(user1Doc.getDocument()).toEqual(initialValues);
    });


    it("users should patch and get onChange", async () => {
        const sharedDocument = new SharedDocumentInstance("test", documentSchema);
        sharedDocument.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user());
        const user2 = test.createUser(ContentGenerator.users.user());

        const user1Doc = await sharedDocument.join(user1);
        const user2Doc = await sharedDocument.join(user2);

        const callback1 = jest.fn();
        const callback2 = jest.fn();

        user1Doc.onChange(callback1);
        user2Doc.onChange(callback2);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
        });

        expect(callback1).toHaveBeenCalledWith({
            fromVersion: 0,
            toVersion: 1,
            integrityCheck: "af3b48a334a6e6033620a6bab5aef3e037df9b781dbbbb32b6a7976d073ce23b",
            operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
        });
        expect(callback2).toHaveBeenCalledWith({
            fromVersion: 0,
            toVersion: 1,
            integrityCheck: "af3b48a334a6e6033620a6bab5aef3e037df9b781dbbbb32b6a7976d073ce23b",
            operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
        });
    });
    
    
    it("should sync on wrong patch", async () => {
        const sharedDocument = new SharedDocumentInstance("test", documentSchema);
        sharedDocument.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));
        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));

        const user1Doc = await sharedDocument.join(user1);
        const user2Doc = await sharedDocument.join(user2);

        const callback1 = jest.fn();
        const callback2 = jest.fn();

        user1Doc.onSync(callback1);
        user2Doc.onSync(callback2);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
        });

        await user1Doc.patch({
            fromVersion: 3,
            toVersion: 4,
            operations: [{ "op": "replace", "path": "/name", "value": "Doe" }],
        });

        expect(callback1).toHaveBeenCalledWith({
            document: {
                ...initialValues,
                quantity: 42,
            },
            version: 1,    
        });
        expect(callback2).not.toHaveBeenCalled();
    });


    it("should sync on wrong patch", async () => {
        const sharedDocument = new SharedDocumentInstance("test", documentSchema);
        sharedDocument.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));
        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));

        const user1Doc = await sharedDocument.join(user1);
        const user2Doc = await sharedDocument.join(user2);

        const callback1 = jest.fn();
        const callback2 = jest.fn();

        user1Doc.onSync(callback1);
        user2Doc.onSync(callback2);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
        });

        await user1Doc.patch({
            fromVersion: 3,
            toVersion: 4,
            operations: [{ "op": "replace", "path": "/name", "value": "Doe" }],
        });

        expect(callback1).toHaveBeenCalledWith({
            document: {
                ...initialValues,
                quantity: 42,
            },
            version: 1,    
        });
        expect(callback2).not.toHaveBeenCalled();
    });

    it("should not apply patch not matching schema", async () => {
        const sharedDocument = new SharedDocumentInstance("test", documentSchema);
        sharedDocument.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read", "update"]),
        ]));

        const user1Doc = await sharedDocument.join(user1);

        const callback1 = jest.fn();

        user1Doc.onChange(callback1);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/password", "value": "security" }],
        });

        expect(callback1).not.toHaveBeenCalled();
    });

    describe("test user permissions", () => {

        it("should not patch without permission", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
    
            const callback1 = jest.fn();
    
            user1Doc.onChange(callback1);
    
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/name", "value": "Jane" }],
            });

            expect(callback1).not.toHaveBeenCalled();
        });
        
        it("should not patch without permission on specific field", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["name"]}),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
    
            const callback1 = jest.fn();
    
            user1Doc.onChange(callback1);
    
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/name", "value": "Jane" }],
            });

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });

            expect(callback1).toHaveBeenCalledWith({
                fromVersion: 0,
                toVersion: 1,
                integrityCheck: "af3b48a334a6e6033620a6bab5aef3e037df9b781dbbbb32b6a7976d073ce23b",
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });
        });


        it("should alter user doc without read permission", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["name"]}),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
    
            expect(user1Doc.getDocument()).toEqual({
                _hid: initialValues._hid,
                description: initialValues.description,
                quantity: 11,
            });
        });
       

        it("should not patch without permission on specific field", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["name"]}),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
    
            const callback1 = jest.fn();
    
            user1Doc.onChange(callback1);
    
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/name", "value": "Jane" }],
            });

            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });

            expect(user1Doc.getDocument()).toEqual({
                _hid: initialValues._hid,
                description: initialValues.description,
                quantity: 42,
            });

            expect(sharedDocument.document).toEqual({
                ...initialValues,
                name: "Jane",
                quantity: 42,
            });
        });

        
        it("should not sync patch operations without permission on specific field", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
    
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["name"]}),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);
    
            const callback1 = jest.fn();
    
            user2Doc.onChange(callback1);
    
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/name", "value": "Jane" }],
            });

            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });

            expect(sharedDocument.document).toEqual({
                _hid: initialValues._hid,
                name: "Jane",
                description: initialValues.description,
                quantity: 42,
            });

            expect(user2Doc.getDocument()).toEqual({
                _hid: initialValues._hid,
                description: initialValues.description,
                quantity: 42,
            });
            console.log("Doc", JSON.stringify(user2Doc.getDocument()));

            expect(user2Doc.version).toBe(2);
            expect(user2Doc.patchHistory).toEqual([
                {
                    integrityCheck: "4601c72cb3694a47d4ac8f559062ef51a82d09742a78eaf7d241cf9b5ffe7888",
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [],
                },
                {
                    integrityCheck: "e59a743271094a1c4e0037823d49f0ba0a8115709921e87098d81ee30a02734a",
                    fromVersion: 1,
                    toVersion: 2,
                    operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
                }
            ]);

            expect(callback1).toHaveBeenNthCalledWith(1, {
                integrityCheck: "4601c72cb3694a47d4ac8f559062ef51a82d09742a78eaf7d241cf9b5ffe7888",
                fromVersion: 0,
                toVersion: 1,
                operations: [],
            });

            expect(callback1).toHaveBeenNthCalledWith(2, {
                integrityCheck: "e59a743271094a1c4e0037823d49f0ba0a8115709921e87098d81ee30a02734a",
                fromVersion: 1,
                toVersion: 2,
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });
        });
        
        
        it("should not sync patch operations without permission on specific field on join", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);

            sharedDocument.setInitialDocument(initialValues);
    
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
    
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["name"]}),
            ]));
    
            const user1Doc = await sharedDocument.join(user1);
    
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/name", "value": "Jane" }],
            });

            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
            });


            const user2Doc = await sharedDocument.join(user2);
    
            const callback1 = jest.fn();
    
            user2Doc.onChange(callback1);

            expect(user2Doc.getDocument()).toEqual({
                _hid: initialValues._hid,
                description: initialValues.description,
                quantity: 42,
            });

            expect(user2Doc.version).toBe(2);
            expect(user2Doc.patchHistory).toEqual([
                {
                    integrityCheck: "",
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [],
                },
                {
                    integrityCheck: "e59a743271094a1c4e0037823d49f0ba0a8115709921e87098d81ee30a02734a",
                    fromVersion: 1,
                    toVersion: 2,
                    operations: [{ "op": "replace", "path": "/quantity", "value": 42 }],
                }
            ]);

            expect(callback1).not.toHaveBeenCalled();
        });

    });
});