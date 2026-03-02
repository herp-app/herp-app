const { jest } = import.meta;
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

    // We need a fresh service instance per test since it's a singleton
    let service: FormCollaborationService;

    beforeAll(async () => {
        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
        // Reset the singleton between tests by accessing the instance
        service = FormCollaborationService.getInstance();
        // Clean up any existing collaborations from previous tests
        for (const collab of service.getCollaborations()) {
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
            const collab = service.createCollaboration("room1", bundleId, entityId);

            expect(collab).toBeDefined();
            expect(collab.name).toBe("room1");
        });


        it("should store the collaboration so it can be retrieved", () => {
            service.createCollaboration("room1", bundleId, entityId);

            const retrieved = service.getCollaboration("room1");
            expect(retrieved).toBeDefined();
            expect(retrieved.name).toBe("room1");
        });


        it("should create multiple collaborations", () => {
            service.createCollaboration("room1", bundleId, entityId);
            service.createCollaboration("room2", bundleId, entityId);

            expect(service.getCollaborations()).toHaveLength(2);
        });

    });


    describe("getCollaboration", () => {

        it("should return undefined for non-existent collaboration", () => {
            const result = service.getCollaboration("nonexistent");

            expect(result).toBeUndefined();
        });


        it("should return the correct collaboration by room name", () => {
            service.createCollaboration("room1", bundleId, entityId);
            service.createCollaboration("room2", bundleId, entityId);

            const result = service.getCollaboration("room2");
            expect(result).toBeDefined();
            expect(result.name).toBe("room2");
        });

    });


    describe("getCollaborations", () => {

        it("should return empty array when no collaborations exist", () => {
            expect(service.getCollaborations()).toHaveLength(0);
        });


        it("should return all collaborations", () => {
            service.createCollaboration("room1", bundleId, entityId);
            service.createCollaboration("room2", bundleId, entityId);
            service.createCollaboration("room3", bundleId, entityId);

            const collabs = service.getCollaborations();
            expect(collabs).toHaveLength(3);
            expect(collabs.map(c => c.name)).toEqual(expect.arrayContaining(["room1", "room2", "room3"]));
        });

    });


    describe("auto-remove on delete", () => {

        it("should remove collaboration from service when deleted", () => {
            const collab = service.createCollaboration("room1", bundleId, entityId);

            expect(service.getCollaborations()).toHaveLength(1);

            collab.delete();

            expect(service.getCollaborations()).toHaveLength(0);
            expect(service.getCollaboration("room1")).toBeUndefined();
        });


        it("should only remove the deleted collaboration, not others", () => {
            const collab1 = service.createCollaboration("room1", bundleId, entityId);
            service.createCollaboration("room2", bundleId, entityId);

            collab1.delete();

            expect(service.getCollaborations()).toHaveLength(1);
            expect(service.getCollaboration("room1")).toBeUndefined();
            expect(service.getCollaboration("room2")).toBeDefined();
        });

    });


    describe("collaboration with users", () => {

        it("should allow joining and patching via service-created collaboration", async () => {
            const collab = service.createCollaboration("room1", bundleId, entityId);
            await collab.setPermissionContentChange(permissionUpdate);
            await collab.setPermissionContentRead(permissionRead);
            collab.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await collab.join(user1);
            user1Doc.setValues({ title: "Updated Title" });

            expect(collab.document.renderedFields.title.value).toBe("Updated Title");
        });


        it("should remove collaboration after all users leave and delete is called", async () => {
            const collab = service.createCollaboration("room1", bundleId, entityId);
            await collab.setPermissionContentChange(permissionUpdate);
            await collab.setPermissionContentRead(permissionRead);
            collab.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            await collab.join(user1);
            collab.leave(user1);
            collab.delete();

            expect(service.getCollaboration("room1")).toBeUndefined();
        });

    });

});
