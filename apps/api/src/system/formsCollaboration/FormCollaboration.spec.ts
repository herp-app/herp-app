import { jest } from '@jest/globals';
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../permissions/PermissionService.js";
import FormCollaboration from "./FormCollaboration.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { ISchema, IPatchServer } from "herp-types";
import HerpId from "../utils/idProvider/IdProvider.js";

const titleField = ConfigurationGenerator.fields.fieldString();
const descriptionField = ConfigurationGenerator.fields.fieldString();

const bundleId = new HerpId("Bundle");
const entityId = new HerpId("Entity");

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
            field: titleField,
            focus: [],
            hid: "Field__string.6836de879d7c8de072947781",
            initialValue: "Hello World",
            path: ["title"],
            schemaPath: ["title"],
            touched: false,
            value: "Hello World",
        },
        description: {
            _hid: "Field__string.6836de879d7c8de072947782",
            changed: false,
            edits: [],
            error: undefined,
            errorShow: false,
            excluded: false,
            //@ts-ignore
            field: descriptionField,
            focus: [],
            hid: "Field__string.6836de879d7c8de072947782",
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


describe("FormCollaboration", () => {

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


    describe("join and leave", () => {

        it("should allow a user to join and get the initial document", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);

            expect(user1Doc).toBeDefined();
            expect(user1Doc.getDocument().renderedFields).toHaveProperty("title");
            expect(user1Doc.getDocument().renderedFields).toHaveProperty("description");
            expect(user1Doc.getDocument().renderedFields.title.value).toBe("Hello World");
            expect(user1Doc.version).toBe(0);
        });


        it("should return existing user doc when same user joins twice", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user1DocAgain = await collaboration.join(user1);

            expect(user1Doc).toBe(user1DocAgain);
        });


        it("should allow multiple users to join", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            expect(user1Doc).toBeDefined();
            expect(user2Doc).toBeDefined();
            expect(user1Doc).not.toBe(user2Doc);
            expect(collaboration.users.size).toBe(2);
        });


        it("should remove user on leave", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            await collaboration.join(user1);
            await collaboration.join(user2);

            expect(collaboration.users.size).toBe(2);

            collaboration.leave(user1);

            expect(collaboration.users.size).toBe(1);
        });


        it("should clean up all users on delete", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            await collaboration.join(user1);
            await collaboration.join(user2);

            const deleteCallback = jest.fn();
            collaboration.onDelete(deleteCallback);

            collaboration.delete();

            expect(deleteCallback).toHaveBeenCalledTimes(1);
        });

    });


    describe("setValues — update existing fields", () => {

        it("should set a single value via setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "New Title" });

            expect(user1Doc.getDocument().renderedFields.title.value).toBe("New Title");
        });


        it("should set multiple values via setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "New Title", description: "New Desc" });

            expect(user1Doc.getDocument().renderedFields.title.value).toBe("New Title");
            expect(user1Doc.getDocument().renderedFields.description.value).toBe("New Desc");
        });


        it("should add user to edits array on setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "New Title" });

            const edits = user1Doc.getDocument().renderedFields.title.edits;
            expect(edits).toHaveLength(1);
            expect(edits[0].userId).toBe(user1._hid.toString());
        });


        it("should not duplicate user in edits array on multiple setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "Title 1" });
            await user1Doc.setValues({ title: "Title 2" });

            const edits = user1Doc.getDocument().renderedFields.title.edits;
            expect(edits).toHaveLength(1);
        });


        it("should add user to collaborators on setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "New Title" });

            const collaborators = user1Doc.getDocument().collaborators;
            expect(collaborators).toHaveLength(1);
            expect(collaborators[0].user._hid).toBe(user1._hid.toString());
        });

    });


    describe("setValues — create new field states", () => {

        it("should create a new field state for a field not in renderedFields", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ newField: "hello" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.newField).toBeDefined();
            expect(rf.newField.value).toBe("hello");
            expect(rf.newField.initialValue).toBe("hello");
            expect(rf.newField.excluded).toBe(false);
            expect(rf.newField.touched).toBe(false);
            expect(rf.newField.changed).toBe(false);
        });


        it("should set path and schemaPath on new field states", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ status: "active" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.status.path).toEqual(["status"]);
            expect(rf.status.schemaPath).toEqual(["status"]);
        });


        it("should add user to edits on new field states", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ status: "active" });

            const edits = user1Doc.getDocument().renderedFields.status.edits;
            expect(edits).toHaveLength(1);
            expect(edits[0].userId).toBe(user1._hid.toString());
        });


        it("should create field states for nested object children", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ address: { city: "Berlin", zip: "10115" } });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf["address.city"]).toBeDefined();
            expect(rf["address.city"].value).toBe("Berlin");
            expect(rf["address.city"].path).toEqual(["address", "city"]);
            expect(rf["address.zip"]).toBeDefined();
            expect(rf["address.zip"].value).toBe("10115");
        });


        it("should create field states for array children", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ tags: ["alpha", "beta"] });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf["tags.0"]).toBeDefined();
            expect(rf["tags.0"].value).toBe("alpha");
            expect(rf["tags.0"].path).toEqual(["tags", "0"]);
            expect(rf["tags.1"]).toBeDefined();
            expect(rf["tags.1"].value).toBe("beta");
        });


        it("should create field states for deeply nested array of objects", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ items: [{ name: "Item A" }, { name: "Item B" }] });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf["items.0.name"]).toBeDefined();
            expect(rf["items.0.name"].value).toBe("Item A");
            expect(rf["items.0.name"].path).toEqual(["items", "0", "name"]);
            expect(rf["items.1.name"]).toBeDefined();
            expect(rf["items.1.name"].value).toBe("Item B");
        });


        it("should mix updating existing and creating new field states", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "Updated Title", newField: 42 });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.title.value).toBe("Updated Title");
            expect(rf.newField).toBeDefined();
            expect(rf.newField.value).toBe(42);
        });


        it("should propagate new field states to other users", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            await user1Doc.setValues({ status: "approved" });

            expect(user2Doc.getDocument().renderedFields.status).toBeDefined();
            expect(user2Doc.getDocument().renderedFields.status.value).toBe("approved");
        });


        it("should handle falsy values correctly for new fields", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ count: 0, flag: false, text: "" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.count.value).toBe(0);
            expect(rf.flag.value).toBe(false);
            expect(rf.text.value).toBe("");
        });

    });


    describe("getValues", () => {

        it("should return values from getValues excluding excluded fields", async () => {
            const excludedInitialValues: IFormCollaborationData = {
                ...initialValues,
                renderedFields: {
                    ...initialValues.renderedFields,
                    hiddenField: {
                        _hid: "Field__string.6836de879d7c8de072947783",
                        changed: false,
                        edits: [],
                        error: undefined,
                        errorShow: false,
                        excluded: true,
                        //@ts-ignore
                        field: titleField,
                        focus: [],
                        hid: "Field__string.6836de879d7c8de072947783",
                        initialValue: "hidden",
                        path: ["hiddenField"],
                        schemaPath: ["hiddenField"],
                        touched: false,
                        value: "hidden",
                    },
                },
            };

            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(excludedInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const values = user1Doc.getValues();

            expect(values).toHaveProperty("title");
            expect(values).toHaveProperty("description");
            expect(values).not.toHaveProperty("hiddenField");
        });


        it("should return correct values from getValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const values = user1Doc.getValues();

            expect(values.title).toBe("Hello World");
            expect(values.description).toBe("This world suffers climate change!");
        });

    });


    describe("patching and onChange callbacks", () => {

        it("should broadcast patch to all users via onChange", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback1 = jest.fn();
            const callback2 = jest.fn();

            user1Doc.onChange(callback1);
            user2Doc.onChange(callback2);

            await user1Doc.setValues({ title: "Updated" });

            expect(callback1).toHaveBeenCalledTimes(1);
            expect(callback2).toHaveBeenCalledTimes(1);
        });


        it("should trigger onChange exactly once per patch", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback1 = jest.fn();
            const callback2 = jest.fn();

            user1Doc.onChange(callback1);
            user2Doc.onChange(callback2);

            // First patch
            await user1Doc.setValues({ title: "Title 1" });

            expect(callback1).toHaveBeenCalledTimes(1);
            expect(callback2).toHaveBeenCalledTimes(1);

            // Second patch
            await user1Doc.setValues({ title: "Title 2" });

            expect(callback1).toHaveBeenCalledTimes(2);
            expect(callback2).toHaveBeenCalledTimes(2);

            // Third patch from user2
            await user2Doc.setValues({ description: "New Desc" });

            expect(callback1).toHaveBeenCalledTimes(3);
            expect(callback2).toHaveBeenCalledTimes(3);
        });


        it("should include correct operations in onChange patch", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);

            const callback1 = jest.fn();
            user1Doc.onChange(callback1);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" }],
            });

            expect(callback1).toHaveBeenCalledTimes(1);
            const patchResult = callback1.mock.calls[0][0] as IPatchServer;
            expect(patchResult.fromVersion).toBe(0);
            expect(patchResult.toVersion).toBe(1);
            expect(patchResult.operations).toContainEqual(
                expect.objectContaining({ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" })
            );
        });


        it("should update version after each patch", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);

            expect(user1Doc.version).toBe(0);

            await user1Doc.setValues({ title: "Title 1" });
            expect(user1Doc.version).toBe(1);

            await user1Doc.setValues({ title: "Title 2" });
            expect(user1Doc.version).toBe(2);
        });


        it("should sync all users' documents after setValues", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            await user1Doc.setValues({ title: "Synced Title" });

            expect(user2Doc.getDocument().renderedFields.title.value).toBe("Synced Title");
            expect(user2Doc.version).toBe(user1Doc.version);
        });


        it("should trigger onSync when version mismatch occurs", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);

            const syncCallback = jest.fn();
            user1Doc.onSync(syncCallback);

            // Send patch with wrong version
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "V1" }],
            });

            // Now send with wrong fromVersion
            await user1Doc.patch({
                fromVersion: 5,
                toVersion: 6,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "V2" }],
            });

            expect(syncCallback).toHaveBeenCalledTimes(1);
        });


        it("should unregister onChange callback with offChange", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);

            const callback = jest.fn();
            user1Doc.onChange(callback);

            await user1Doc.setValues({ title: "First" });
            expect(callback).toHaveBeenCalledTimes(1);

            user1Doc.offChange(callback);

            await user1Doc.setValues({ title: "Second" });
            expect(callback).toHaveBeenCalledTimes(1);
        });

    });


    describe("setValues — schema-aware", () => {

        const contentSchema: ISchema = {
            title: {
                _hid: "Field__string.aaa000000000000000000001",
                type: "field",
                fieldType: "string",
                bundle: "TestBundle",
                name: "title",
                label: "Title",
            },
            description: {
                _hid: "Field__string.aaa000000000000000000002",
                type: "field",
                fieldType: "string",
                bundle: "TestBundle",
                name: "description",
                label: "Description",
                optional: true,
            },
            address: {
                _hid: "Field__document.aaa000000000000000000003",
                type: "field",
                fieldType: "document",
                bundle: "TestBundle",
                name: "address",
                label: "Address",
                fields: {
                    street: {
                        _hid: "Field__string.aaa000000000000000000004",
                        type: "field",
                        fieldType: "string",
                        bundle: "TestBundle",
                        name: "street",
                        label: "Street",
                    },
                    city: {
                        _hid: "Field__string.aaa000000000000000000005",
                        type: "field",
                        fieldType: "string",
                        bundle: "TestBundle",
                        name: "city",
                        label: "City",
                    },
                },
            },
            tags: {
                _hid: "Field__multiple.aaa000000000000000000006",
                type: "field",
                fieldType: "multiple",
                bundle: "TestBundle",
                name: "tags",
                label: "Tags",
                items: {
                    _hid: "Field__string.aaa000000000000000000007",
                    type: "field",
                    fieldType: "string",
                    bundle: "TestBundle",
                    name: "tag",
                    label: "Tag",
                },
            },
        } as unknown as ISchema;

        const emptyInitialValues: IFormCollaborationData = {
            _hid: "Test.aaaaaaaaaaaaaaaaaaaaaaaa",
            collaborators: [],
            renderedFields: {},
            initialContent: {},
        };


        it("should generate proper field states for default fields using schema", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "Hello", description: "World" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.title).toBeDefined();
            expect(rf.title.value).toBe("Hello");
            expect(rf.title._hid).toBe("Field__string.aaa000000000000000000001");
            expect(rf.title.path).toEqual(["title"]);
            expect(rf.title.schemaPath).toEqual(["title"]);
            expect(rf.title.excluded).toBe(false);

            expect(rf.description).toBeDefined();
            expect(rf.description.value).toBe("World");
        });


        it("should generate proper field states for document fields using schema", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ address: { street: "Main St", city: "Berlin" } });

            const rf = user1Doc.getDocument().renderedFields;

            // Document parent should be excluded
            expect(rf.address).toBeDefined();
            expect(rf.address.excluded).toBe(true);
            expect(rf.address._hid).toBe("Field__document.aaa000000000000000000003");

            // Sub-fields should be created with proper paths
            expect(rf["address.street"]).toBeDefined();
            expect(rf["address.street"].value).toBe("Main St");
            expect(rf["address.street"].path).toEqual(["address", "street"]);
            expect(rf["address.street"].schemaPath).toEqual(["address", "fields", "street"]);
            expect(rf["address.street"].excluded).toBe(false);

            expect(rf["address.city"]).toBeDefined();
            expect(rf["address.city"].value).toBe("Berlin");
        });


        it("should generate proper field states for multiple fields using schema", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ tags: ["alpha", "beta", "gamma"] });

            const rf = user1Doc.getDocument().renderedFields;

            // Multiple container
            expect(rf.tags).toBeDefined();
            expect(rf.tags._hid).toBe("Field__multiple.aaa000000000000000000006");
            expect(rf.tags.value).toEqual(["alpha", "beta", "gamma"]);

            // Array elements
            expect(rf["tags.0"]).toBeDefined();
            expect(rf["tags.0"].value).toBe("alpha");
            expect(rf["tags.0"].path).toEqual(["tags", "0"]);
            expect(rf["tags.0"].schemaPath).toEqual(["tags", "items"]);

            expect(rf["tags.1"]).toBeDefined();
            expect(rf["tags.1"].value).toBe("beta");

            expect(rf["tags.2"]).toBeDefined();
            expect(rf["tags.2"].value).toBe("gamma");
        });


        it("should preserve existing field metadata when updating value via schema", async () => {
            const withExistingFields: IFormCollaborationData = {
                _hid: "Test.bbbbbbbbbbbbbbbbbbbbbbbb",
                collaborators: [],
                renderedFields: {
                    title: {
                        _hid: "Field__string.aaa000000000000000000001",
                        changed: true,
                        edits: [{ userId: "existingUser" }],
                        error: "some error",
                        errorShow: true,
                        excluded: false,
                        focus: [{ userId: "existingUser" }],
                        path: ["title"],
                        schemaPath: ["title"],
                        touched: true,
                        initialValue: "Original",
                        value: "Original",
                    },
                },
                initialContent: {},
            };

            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(withExistingFields);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ title: "Updated" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.title.value).toBe("Updated");
            // Metadata should be preserved
            expect(rf.title.changed).toBe(true);
            expect(rf.title.touched).toBe(true);
            expect(rf.title.error).toBe("some error");
            expect(rf.title.errorShow).toBe(true);
            expect(rf.title.focus).toEqual(expect.arrayContaining([expect.objectContaining({ userId: "existingUser" })]));
            // Original editor + new user
            expect(rf.title.edits.length).toBeGreaterThanOrEqual(1);
            expect(rf.title.edits[0].userId).toBe("existingUser");
        });


        it("should not add user to edits for excluded (document parent) fields", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            await user1Doc.setValues({ address: { street: "Main St", city: "Berlin" } });

            const rf = user1Doc.getDocument().renderedFields;
            // Document parent is excluded — no edits
            expect(rf.address.edits).toEqual([]);
            // Sub-fields should have user in edits
            expect(rf["address.street"].edits).toHaveLength(1);
            expect(rf["address.street"].edits[0].userId).toBe(user1._hid.toString());
        });


        it("should generate all schema fields even without values", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            // Only set title, but schema has title, description, address, tags
            await user1Doc.setValues({ title: "Hello" });

            const rf = user1Doc.getDocument().renderedFields;
            expect(rf.title).toBeDefined();
            expect(rf.title.value).toBe("Hello");
            // Other schema fields should also be generated (with undefined values)
            expect(rf.description).toBeDefined();
            expect(rf.address).toBeDefined();
            expect(rf.tags).toBeDefined();
        });


        it("should propagate schema-aware field states to other users", async () => {
            const collaboration = new FormCollaboration("TestSchema", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setContentFieldSchema(contentSchema);
            collaboration.setInitialDocument(emptyInitialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            await user1Doc.setValues({ address: { street: "Main St", city: "Berlin" } });

            // User2 should see the schema-generated document structure
            const rf2 = user2Doc.getDocument().renderedFields;
            expect(rf2.address).toBeDefined();
            expect(rf2.address.excluded).toBe(true);
            expect(rf2["address.street"]).toBeDefined();
            expect(rf2["address.street"].value).toBe("Main St");
            expect(rf2["address.city"].value).toBe("Berlin");
        });

    });


    describe("setValues from another user propagation", () => {

        it("should propagate setValues from user1 to user2 via onChange", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback2 = jest.fn();
            user2Doc.onChange(callback2);

            await user1Doc.setValues({ title: "From User1" });

            expect(callback2).toHaveBeenCalledTimes(1);
            expect(user2Doc.getDocument().renderedFields.title.value).toBe("From User1");
        });


        it("should track edits from both users correctly", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            await user1Doc.setValues({ title: "From User1" });
            await user2Doc.setValues({ title: "From User2" });

            const edits = collaboration.document.renderedFields.title.edits;
            expect(edits).toHaveLength(2);
            expect(edits.map(e => e.userId)).toContain(user1._hid.toString());
            expect(edits.map(e => e.userId)).toContain(user2._hid.toString());
        });


        it("should propagate new field states created by another user", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback2 = jest.fn();
            user2Doc.onChange(callback2);

            await user1Doc.setValues({ newServiceField: "from-app" });

            expect(callback2).toHaveBeenCalledTimes(1);
            expect(user2Doc.getDocument().renderedFields.newServiceField).toBeDefined();
            expect(user2Doc.getDocument().renderedFields.newServiceField.value).toBe("from-app");
        });

    });

});
