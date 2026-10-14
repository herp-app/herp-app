import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../permissions/PermissionService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import FormCollaboration from "./FormCollaboration.js";

const HASH = "$2b$10$collaborator-hash-of-a-participant";

/**
 * The collaborators list of a live form is part of the shared document every participant
 * receives: it names each editor by their directory view, never by their roles or password hash.
 */
describe("FormCollaborationUser collaborators", () => {

    const test = new TestSetup();
    const ps = PermissionService.getInstance();
    const permissionUpdate = ps.schema.build(ContentGenerator.users.permission("Test", ["update"]));
    const permissionRead = ps.schema.build(ContentGenerator.users.permission("Test", ["read"]));

    beforeAll(async () => { await test.beforeAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });
    afterAll(async () => { await test.afterAll(); });

    it("adds an editor without roles or credentials", async () => {
        const collaboration = new FormCollaboration("Test", new HerpId("Bundle"), new HerpId("Entity"));
        await collaboration.setPermissionContentChange(permissionUpdate);
        await collaboration.setPermissionContentRead(permissionRead);
        collaboration.setInitialDocument({ _hid: "Test.6836de879d7c8de072947781", collaborators: [], renderedFields: {} });

        const editor = test.createUser({
            ...ContentGenerator.users.user([ContentGenerator.users.permission("Test", ["read", "update"])]),
            realName: "Editor",
            password: HASH,
        });
        const editorDoc = await collaboration.join(editor);
        await editorDoc.setValues({ title: "New Title" });

        const collaborators = editorDoc.getDocument().collaborators;
        expect(collaborators).toHaveLength(1);
        expect(collaborators[0].user._hid).toBe(editor._hid.toString());
        expect(collaborators[0].user.realName).toBe("Editor");
        expect(collaborators[0].user).not.toHaveProperty("roles");
        expect(collaborators[0].user).not.toHaveProperty("password");

        // What another participant receives.
        const other = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Test", ["read", "update"])]));
        const otherDoc = await collaboration.join(other);
        expect(otherDoc.getDocument().collaborators.map((entry) => entry.user._hid)).toContain(editor._hid.toString());
        expect(JSON.stringify(otherDoc.getDocument())).not.toContain(HASH);
    });
});
