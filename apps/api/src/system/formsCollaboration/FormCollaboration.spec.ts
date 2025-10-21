import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import Permission from "../permissions/Permission.js";
import PermissionService from "../permissions/PermissionService.js";
import FormCollaboration from "./FormCollaboration.js";
import { IFormCollaborationData } from "./FormCollaborationData.js";

const documentSchema = new Schema("Test").load({
    name: ConfigurationGenerator.fields.fieldString(),
    description: ConfigurationGenerator.fields.fieldString(),
    quantity: ConfigurationGenerator.fields.fieldNumber(),
});

const initialValues: IFormCollaborationData = {
    _hid: "Test.6836de879d7c8de072947781",
    collaborators: [],
    renderedFields: {
        title: {
            _hid: "Field__string.6836de879d7c8de072947781",
            changed: false,
            edits: [],
            error: undefined,
            errorShow: false,
            excluded: false,
            //@ts-ignore
            field: ConfigurationGenerator.fields.fieldString(),
            focus: [],
            hid: "Field__string.6836de879d7c8de072947781",
            initialValue: "Hello World",
            path: ["title"],
            schemaPath: ["title"],
            touched: false,
            value: "Hello World",
        },
        description: {
            _hid: "Field__string.6836de879d7c8de072947781",
            changed: false,
            edits: [],
            error: undefined,
            errorShow: false,
            excluded: false,
            //@ts-ignore
            field: ConfigurationGenerator.fields.fieldString(),
            focus: [],
            hid: "Field__string.6836de879d7c8de072947781",
            initialValue: "This world suffers climate change!",
            path: ["description"],
            schemaPath: ["description"],
            touched: false,
            value: "This world suffers climate change!",
        },
    },
    initialContent: {
        _hid: "Test.12345",
        title: "Hello World",
        description: "This world suffers climate change!",
    }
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



    it("should not patch on forbidden field", async () => {
        const collaboration = new FormCollaboration("Test");
        await collaboration.setPermissionContentChange(permissionUpdate);
        await collaboration.setPermissionContentRead(permissionRead);

        collaboration.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
        ]));

        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
            ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
        ]));

        const user1Doc = await collaboration.join(user1);
        const user2Doc = await collaboration.join(user2);

        const callback1 = jest.fn();
        const callback2 = jest.fn();

        user1Doc.onChange(callback1);
        user2Doc.onChange(callback2);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" }],
        });

        expect(callback2).toHaveBeenCalled();
        expect(callback1.mock.calls[0][0].operations).toHaveLength(1);
        expect(callback2.mock.calls[0][0].operations).toHaveLength(0);
    });


    it("should not apply patch from forbidden field to main document", async () => {
        const collaboration = new FormCollaboration("Test");
        await collaboration.setPermissionContentChange(permissionUpdate);
        await collaboration.setPermissionContentRead(permissionRead);

        collaboration.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
        ]));

        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
            ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
        ]));

        const user1Doc = await collaboration.join(user1);
        const user2Doc = await collaboration.join(user2);

        const callback1 = jest.fn();
        const callback2 = jest.fn();

        user1Doc.onChange(callback1);
        user2Doc.onChange(callback2);

        await user2Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" }],
        });

        expect(callback1).not.toHaveBeenCalled();
    });


    it("should not get forbidden fields on initial document", async () => {
        const collaboration = new FormCollaboration("Test");
        await collaboration.setPermissionContentChange(permissionUpdate);
        await collaboration.setPermissionContentRead(permissionRead);

        collaboration.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
        ]));

        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
            ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
        ]));

        const user1Doc = await collaboration.join(user1);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" }],
        });


        const user2Doc = await collaboration.join(user2);

        expect(user2Doc.getDocument().renderedFields).not.toHaveProperty("title");
        expect(user1Doc.getDocument().renderedFields).toHaveProperty("title");
    });
        


    it("should also remove fields when patch is complete renderedField", async () => {
        const collaboration = new FormCollaboration("Test");
        await collaboration.setPermissionContentChange(permissionUpdate);
        await collaboration.setPermissionContentRead(permissionRead);

        collaboration.setInitialDocument(initialValues);

        const user1 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
        ]));

        const user2 = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Test", ["read"]),
            ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
        ]));

        const user1Doc = await collaboration.join(user1);

        await user1Doc.patch({
            fromVersion: 0,
            toVersion: 1,
            operations: [{ "op": "replace", "path": "/renderedFields", "value": {
                title: {
                    ...initialValues.renderedFields.title,
                }
            }}],
        });

        const user2Doc = await collaboration.join(user2);

        expect(user2Doc.getDocument().renderedFields).not.toHaveProperty("title");
        expect(user1Doc.getDocument().renderedFields).toHaveProperty("title");
    });
        
        
});