import { jest } from '@jest/globals';
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../permissions/PermissionService.js";
import FormCollaboration from "./FormCollaboration.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";
import type { IPatchServer } from "herp-types";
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


describe("FormCollaboration Permissions", () => {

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


    describe("write permissions", () => {

        it("should not patch on forbidden field (no write permission on title)", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback1 = jest.fn();
            user1Doc.onChange(callback1);

            // user2 tries to patch the forbidden title field
            await user2Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Forbidden Change" }],
            });

            // user1 should NOT receive this change
            expect(callback1).not.toHaveBeenCalled();
            // main document should be unchanged
            expect(collaboration.document.renderedFields.title.value).toBe("Hello World");
        });


        it("should reject the whole patch when the current form state matches a field-less filter-disallow", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            // user2 may update in general, but not while title === "Hello World"
            // (the current state) — a field-LESS filter disallow, exactly the
            // "no edit once done==true" shape. The masking path skips field-less
            // filters, so only the strict record-state gate rejects this.
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", filter: JSON.stringify({title: {$eq: "Hello World"}})}),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback1 = jest.fn();
            user1Doc.onChange(callback1);

            // user2 patches the description (a field-level ALLOWED field), but the
            // record state matches the deny filter, so the whole patch is rejected.
            await user2Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/description/value", "value": "Should be blocked" }],
            });

            expect(callback1).not.toHaveBeenCalled();
            expect(collaboration.document.renderedFields.description.value).toBe("This world suffers climate change!");
        });


        it("should allow patch on permitted field even when another field is forbidden", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
            ]));

            const user2Doc = await collaboration.join(user2);

            const callback = jest.fn();
            user2Doc.onChange(callback);

            // user2 patches the allowed description field
            await user2Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/description/value", "value": "Allowed Change" }],
            });

            expect(callback).toHaveBeenCalledTimes(1);
            expect(collaboration.document.renderedFields.description.value).toBe("Allowed Change");
        });


        it("should judge a change by the owner fields of the record the room edits, so an own grant reaches its owner only", async () => {
            const notes = "Content__crm__notes";
            const ownGrants = () => ContentGenerator.users.user([ContentGenerator.users.permission(notes, ["read", "updateOwn"])]);
            const owner = test.createUser(ownGrants());
            const stranger = test.createUser(ownGrants());
            const openRoom = async (ownership?: { _hid: string; createdBy: string }) => {
                const room = new FormCollaboration(notes, bundleId, entityId);
                await room.setPermissionContentChange(ps.schema.build(ContentGenerator.users.permission(notes, ["update"])));
                await room.setPermissionContentRead(ps.schema.build(ContentGenerator.users.permission(notes, ["read"])));
                room.setInitialDocument(initialValues);
                if (ownership) {
                    room.setRecordOwnership(ownership);
                }
                return room;
            };
            const retitle = (doc: { version: number; patch: (patch: IPatchServer) => Promise<unknown> }, title: string) => doc.patch({
                fromVersion: doc.version,
                toVersion: doc.version + 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": title }],
            } as IPatchServer);

            // The form values name no owner: the room's record does.
            const ownersNote = await openRoom({ _hid: `${notes}.6836de879d7c8de072947790`, createdBy: owner._hid.toString() });
            const ownerDoc = await ownersNote.join(owner);
            const strangerDoc = await ownersNote.join(stranger);
            await retitle(ownerDoc, "The owner's title");
            expect(ownersNote.document.renderedFields.title.value).toBe("The owner's title");
            await retitle(strangerDoc, "A stranger's title");
            expect(ownersNote.document.renderedFields.title.value).toBe("The owner's title");

            // A create form's room names no record: what a participant creates there is theirs.
            const createRoom = await openRoom();
            await retitle(await createRoom.join(stranger), "A new note");
            expect(createRoom.document.renderedFields.title.value).toBe("A new note");
        });


        it("should not allow any write when user has no update permission at all", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            // Document-level permissions (block overall access)
            await collaboration.setPermissionToChange(permissionUpdate);
            await collaboration.setPermissionToRead(permissionRead);
            // Content-level permissions (field-level filtering)
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const userReadOnly = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
            ]));

            const userReadOnlyDoc = await collaboration.join(userReadOnly);

            const callback = jest.fn();
            userReadOnlyDoc.onChange(callback);

            await userReadOnlyDoc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Should Not Work" }],
            });

            expect(callback).not.toHaveBeenCalled();
            expect(collaboration.document.renderedFields.title.value).toBe("Hello World");
        });


        it("should still allow other users to patch even when one user is read-only", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionToChange(permissionUpdate);
            await collaboration.setPermissionToRead(permissionRead);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const userFull = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));
            const userReadOnly = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
            ]));

            const userFullDoc = await collaboration.join(userFull);
            const userReadOnlyDoc = await collaboration.join(userReadOnly);

            const callbackReadOnly = jest.fn();
            userReadOnlyDoc.onChange(callbackReadOnly);

            await userFullDoc.setValues({ title: "Full User Update" });

            // Read-only user should still receive the change via onChange
            expect(callbackReadOnly).toHaveBeenCalledTimes(1);
            expect(userReadOnlyDoc.getDocument().renderedFields.title.value).toBe("Full User Update");
        });

    });


    describe("read permissions", () => {

        it("should not receive patch for field with no read permission", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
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

            expect(callback1).toHaveBeenCalledTimes(1);
            expect(callback2).toHaveBeenCalledTimes(1);

            // user1 receives the full operation
            expect((callback1.mock.calls[0][0] as IPatchServer).operations).toHaveLength(1);
            // user2 receives empty operations (filtered out)
            expect((callback2.mock.calls[0][0] as IPatchServer).operations).toHaveLength(0);
        });


        it("should not include forbidden fields in initial document on join", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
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

            expect(user1Doc.getDocument().renderedFields).toHaveProperty("title");
            expect(user1Doc.getDocument().renderedFields).toHaveProperty("description");
            expect(user2Doc.getDocument().renderedFields).not.toHaveProperty("title");
            expect(user2Doc.getDocument().renderedFields).toHaveProperty("description");
        });


        it("should not include forbidden fields when user joins after patches were applied", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
            ]));

            const user1Doc = await collaboration.join(user1);

            // Apply patches before user2 joins
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "Hello Moon" }],
            });

            const user2Doc = await collaboration.join(user2);

            expect(user2Doc.getDocument().renderedFields).not.toHaveProperty("title");
            expect(user1Doc.getDocument().renderedFields).toHaveProperty("title");
        });


        it("should also filter fields when patch replaces complete renderedFields", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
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


        it("should receive patches for allowed fields even when some fields are forbidden", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            const callback2 = jest.fn();
            user2Doc.onChange(callback2);

            // Patch the description (user2 CAN read this)
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ "op": "replace", "path": "/renderedFields/description/value", "value": "Visible Change" }],
            });

            expect(callback2).toHaveBeenCalledTimes(1);
            expect((callback2.mock.calls[0][0] as IPatchServer).operations).toHaveLength(1);
            expect(user2Doc.getDocument().renderedFields.description.value).toBe("Visible Change");
        });

    });


    describe("combined read and write permissions", () => {

        it("should filter both read and write correctly for different users", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            // user1: full access
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            // user2: no write on title
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
            ]));

            // user3: no read on title
            const user3 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);
            const user3Doc = await collaboration.join(user3);

            const callback1 = jest.fn();
            const callback2 = jest.fn();
            const callback3 = jest.fn();

            user1Doc.onChange(callback1);
            user2Doc.onChange(callback2);
            user3Doc.onChange(callback3);

            // user1 changes title - should be applied
            await user1Doc.setValues({ title: "User1 Title" });

            // All users receive the onChange...
            expect(callback1).toHaveBeenCalledTimes(1);
            expect(callback2).toHaveBeenCalledTimes(1);
            expect(callback3).toHaveBeenCalledTimes(1);

            // ...but user3 does not see the title value change operations
            expect((callback3.mock.calls[0][0] as IPatchServer).operations.some(
                op => op.path && op.path.startsWith("/renderedFields/title")
            )).toBe(false);

            // user1 sees the title
            expect(user1Doc.getDocument().renderedFields.title.value).toBe("User1 Title");
            // user2 sees the title (has read permission)
            expect(user2Doc.getDocument().renderedFields.title.value).toBe("User1 Title");
            // user3 does NOT have the title field at all
            expect(user3Doc.getDocument().renderedFields).not.toHaveProperty("title");
        });


        it("should correctly count onChange callbacks across all permission levels", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const userFull = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const userNoWriteTitle = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
            ]));

            const userNoReadTitle = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], {type: "disallow", fields: ["title"]}),
            ]));

            const fullDoc = await collaboration.join(userFull);
            const noWriteTitleDoc = await collaboration.join(userNoWriteTitle);
            const noReadTitleDoc = await collaboration.join(userNoReadTitle);

            const callbackFull = jest.fn();
            const callbackNoWrite = jest.fn();
            const callbackNoRead = jest.fn();

            fullDoc.onChange(callbackFull);
            noWriteTitleDoc.onChange(callbackNoWrite);
            noReadTitleDoc.onChange(callbackNoRead);

            // 3 patches from full user
            await fullDoc.setValues({ title: "A" });
            await fullDoc.setValues({ description: "B" });
            await fullDoc.setValues({ title: "C" });

            // Each onChange fires once per patch for all users
            expect(callbackFull).toHaveBeenCalledTimes(3);
            expect(callbackNoWrite).toHaveBeenCalledTimes(3);
            expect(callbackNoRead).toHaveBeenCalledTimes(3);
        });


        it("should maintain main document integrity regardless of permissions", async () => {
            const collaboration = new FormCollaboration("Test", bundleId, entityId);
            await collaboration.setPermissionContentChange(permissionUpdate);
            await collaboration.setPermissionContentRead(permissionRead);
            collaboration.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], {type: "disallow", fields: ["title"]}),
            ]));

            const user1Doc = await collaboration.join(user1);
            const user2Doc = await collaboration.join(user2);

            // user1 updates title
            await user1Doc.setValues({ title: "User1 Title" });
            // user2 tries to update title (should be blocked)
            await user2Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ "op": "replace", "path": "/renderedFields/title/value", "value": "User2 Title" }],
            });
            // user2 updates description (allowed)
            await user2Doc.setValues({ description: "User2 Description" });

            // main document should have user1's title and user2's description
            expect(collaboration.document.renderedFields.title.value).toBe("User1 Title");
            expect(collaboration.document.renderedFields.description.value).toBe("User2 Description");
        });

    });

});
