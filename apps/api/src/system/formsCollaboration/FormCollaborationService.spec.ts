import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../permissions/PermissionService.js";
import FormCollaborationService from "./FormCollaborationService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import type { IFormCollaborationData } from "./FormCollaborationData.js";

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
            initialValue: "Description",
            path: ["description"],
            schemaPath: ["description"],
            touched: false,
            value: "Description",
        },
    },
    initialContent: {
        _hid: "Test.12345",
        title: "Hello World",
        description: "Description",
    }
};


describe("FormCollaborationService", () => {

    const test = new TestSetup();

    const ps = PermissionService.getInstance();
    const permissionUpdate = ps.schema.build(ContentGenerator.users.permission("Test", ["update"]));
    const permissionRead = ps.schema.build(ContentGenerator.users.permission("Test", ["read"]));

    // We need a fresh app instance per test since it's a singleton
    let app: FormCollaborationService;

    beforeAll(async () => {
        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        // Reset the singleton between tests by accessing the instance
        app = FormCollaborationService.getInstance();
        // Clean up any existing collaborations from previous tests
        for (const collab of app.getCollaborations()) {
            collab.delete();
        }
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });


    describe("createCollaboration", () => {

        it("should create a new collaboration", () => {
            const collab = app.createCollaboration("room1", bundleId, entityId);

            expect(collab).toBeDefined();
            expect(collab.name).toBe("room1");
        });


        it("should store the collaboration so it can be retrieved", () => {
            app.createCollaboration("room1", bundleId, entityId);

            const retrieved = app.getCollaboration("room1");
            expect(retrieved).toBeDefined();
            expect(retrieved.name).toBe("room1");
        });


        it("should create multiple collaborations", () => {
            app.createCollaboration("room1", bundleId, entityId);
            app.createCollaboration("room2", bundleId, entityId);

            expect(app.getCollaborations()).toHaveLength(2);
        });

    });


    describe("getCollaboration", () => {

        it("should return undefined for non-existent collaboration", () => {
            const result = app.getCollaboration("nonexistent");

            expect(result).toBeUndefined();
        });


        it("should return the correct collaboration by room name", () => {
            app.createCollaboration("room1", bundleId, entityId);
            app.createCollaboration("room2", bundleId, entityId);

            const result = app.getCollaboration("room2");
            expect(result).toBeDefined();
            expect(result.name).toBe("room2");
        });

    });


    describe("getCollaborations", () => {

        it("should return empty array when no collaborations exist", () => {
            expect(app.getCollaborations()).toHaveLength(0);
        });


        it("should return all collaborations", () => {
            app.createCollaboration("room1", bundleId, entityId);
            app.createCollaboration("room2", bundleId, entityId);
            app.createCollaboration("room3", bundleId, entityId);

            const collabs = app.getCollaborations();
            expect(collabs).toHaveLength(3);
            expect(collabs.map(c => c.name)).toEqual(expect.arrayContaining(["room1", "room2", "room3"]));
        });

    });


    describe("auto-remove on delete", () => {

        it("should remove collaboration from app when deleted", () => {
            const collab = app.createCollaboration("room1", bundleId, entityId);

            expect(app.getCollaborations()).toHaveLength(1);

            collab.delete();

            expect(app.getCollaborations()).toHaveLength(0);
            expect(app.getCollaboration("room1")).toBeUndefined();
        });


        it("should only remove the deleted collaboration, not others", () => {
            const collab1 = app.createCollaboration("room1", bundleId, entityId);
            app.createCollaboration("room2", bundleId, entityId);

            collab1.delete();

            expect(app.getCollaborations()).toHaveLength(1);
            expect(app.getCollaboration("room1")).toBeUndefined();
            expect(app.getCollaboration("room2")).toBeDefined();
        });

    });


    describe("collaboration with users", () => {

        it("should allow joining and patching via app-created collaboration", async () => {
            const collab = app.createCollaboration("room1", bundleId, entityId);
            await collab.setPermissionContentChange(permissionUpdate);
            await collab.setPermissionContentRead(permissionRead);
            collab.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collab.join(user1);
            await user1Doc.setValues({ title: "Updated Title" });

            expect(collab.document.renderedFields.title.value).toBe("Updated Title");
        });


        it("should remove collaboration after all users leave and delete is called", async () => {
            const collab = app.createCollaboration("room1", bundleId, entityId);
            await collab.setPermissionContentChange(permissionUpdate);
            await collab.setPermissionContentRead(permissionRead);
            collab.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            await collab.join(user1);
            collab.leave(user1);
            collab.delete();

            expect(app.getCollaboration("room1")).toBeUndefined();
        });

    });

});
