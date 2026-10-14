import type { IValues } from "../fields/BaseCollection.js";
import type { IPermission } from "../permissions/Permission.js";
import type User from "../user/User.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { apiKeyHid, createApiKey } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import SocketService from "../../api/websocket/SocketService.js";
import HerpId from "../utils/idProvider/IdProvider.js";

// Content writes emit on the events socket namespace; it is irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * A default-role user cannot read another user's api-key secret (0.8.6).
 *
 * The installation's default "User" role grants `Content: all`, which also matches
 * `Content__system__userApiKeys`. The content-read path (ContentResolver.findContent and
 * getContentById, behind GET /api/content/system/userApiKeys[/:id]) still hands out no secret: the
 * secret field is `sensitive`, so no read returns it, and api keys are owner-scoped guarded rows
 * (guardedEntities.rowScope, canSeeRow), so another user's key is not returned at all. The
 * assertions hold whichever of the two stops it.
 *
 * e2e against an in-memory Mongo with the real permission system (no permission mocks); the
 * resolvers are called with exactly the arguments the REST handlers pass.
 */
describe("Default-role users cannot read other users' api-key secrets", () => {

    const test = new TestSetup();

    // The installation's default "User" role, as POST /api/install creates it (routes/install.ts).
    const INSTALL_DEFAULT_USER_PERMISSIONS: Array<IPermission> = [
        { label: "Bundles", type: "allow", schema: "Bundle", actions: ["read"] },
        { label: "Entities", type: "allow", schema: "Entity", actions: ["read"] },
        { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
        { label: "Fields", type: "allow", schema: "Field", actions: ["read"] },
        { label: "Menus", type: "allow", schema: "Menu", actions: ["read"] },
        { label: "Layouts", type: "allow", schema: "Layout", actions: ["read"] },
        { label: "Forms", type: "allow", schema: "Form", actions: ["read"] },
        { label: "Form Collaboration", type: "allow", schema: "FormCollaboration", actions: ["all"] },
        { label: "Views", type: "allow", schema: "View", actions: ["read"] },
        { label: "Apps", type: "allow", schema: "App", actions: ["read"] },
        { label: "Field Widgets", type: "allow", schema: "FieldWidget", actions: ["read"] },
        { label: "Field Widget Types", type: "allow", schema: "FieldWidgetType", actions: ["read"] },
        { label: "Displays", type: "allow", schema: "Display", actions: ["read"] },
        { label: "Layout Embedded", type: "allow", schema: "LayoutEmbedded", actions: ["read"] },
        { label: "Personas", type: "allow", schema: "Persona", actions: ["read"] },
        { label: "Dashboards", type: "allow", schema: "Dashboard", actions: ["read"] },
        { label: "Timelines", type: "allow", schema: "Timeline", actions: ["read"] },
        { label: "Comments", type: "allow", schema: "Comment", actions: ["read", "create"] },
        { label: "Versions", type: "allow", schema: "Version", actions: ["read"] },
        { label: "Notifications", type: "allow", schema: "Notification", actions: ["read", "update", "delete"] },
        { label: "Assets", type: "allow", schema: "Asset", actions: ["read", "create", "update", "delete"] },
        { label: "Asset records", type: "allow", schema: "Content__system__assets", actions: ["read", "create", "update", "delete"] },
        { label: "Extend vocabularies", type: "allow", schema: "Vocabulary", actions: ["extend"] },
        { label: "Vocabulary records", type: "allow", schema: "Content__system__vocabularies", actions: ["read"] },
        { label: "Asset types", type: "allow", schema: "AssetType", actions: ["read"] },
    ];

    // Mirrors the server: pluginTenant always sets request.tenant (the oldest tenant when no
    // X-Tenant header is sent).
    const TENANT = new HerpId("Content__system__tenants").toString();

    // Owners of the two victim keys. Users, roles and api keys are installation-wide
    // (disableTenantScope), so no tenant rides on them.
    const ADMIN_USER_HID = new HerpId("Content__system__users").toString();
    const VICTIM_USER_HID = new HerpId("Content__system__users").toString();

    const ADMIN_SECRET = "ADMIN-SECRET-9f3a1c";
    const VICTIM_SECRET = "VICTIM-SECRET-42b7e0";

    let attacker: User;

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Prime the content-permission catalogue (registers Content__system__userApiKeys etc.).
        ContentResolver.getInstance();
        // The attacker: an ordinary user holding exactly the installation default User role (no
        // admin or Special grant).
        attacker = test.createUser(ContentGenerator.users.user(INSTALL_DEFAULT_USER_PERMISSIONS));
    });

    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    /**
     * Control: the secret genuinely lives on the stored record and is retrievable at the system
     * layer (no permission gate). This proves the attacker-side "secret not obtained" assertions
     * below are meaningful and not vacuous, and that a supplied secret is stored verbatim.
     * Independent of any REST/resolver hardening.
     */
    it("control: the secret is actually stored on the key record", async () => {
        const key = await createApiKey(VICTIM_USER_HID, "Control key", "CONTROL-SECRET-abc123");
        const stored = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity: "userApiKeys", id: apiKeyHid(key) });
        expect(String(stored.values.secret)).toBe("CONTROL-SECRET-abc123");
    });

    it("single GET (GET /api/content/system/userApiKeys/:id) does not leak an admin's secret", async () => {
        const adminKey = await createApiKey(ADMIN_USER_HID, "Admin personal key", ADMIN_SECRET);

        const got = await ContentResolver.getInstance().getContentById({
            user: attacker,
            bundle: "system",
            entity: "userApiKeys",
            id: apiKeyHid(adminKey),
            tenant: TENANT,
        }) as IValues | undefined;

        expect(got?.secret).not.toBe(ADMIN_SECRET);
    });

    it("list (GET /api/content/system/userApiKeys) does not leak other users' secrets, tenant header set", async () => {
        await createApiKey(ADMIN_USER_HID, "Admin personal key", ADMIN_SECRET);
        await createApiKey(VICTIM_USER_HID, "Victim personal key", VICTIM_SECRET);

        const list = await ContentResolver.getInstance().findContent({
            user: attacker,
            bundle: "system",
            entity: "userApiKeys",
            tenant: TENANT,
        });
        const secrets = list.data.map((row) => (row as IValues).secret);

        expect(secrets).not.toContain(ADMIN_SECRET);
        expect(secrets).not.toContain(VICTIM_SECRET);
    });

    it("list without a tenant isolates the pure permission check (no tenant filter confound)", async () => {
        await createApiKey(ADMIN_USER_HID, "Admin personal key", ADMIN_SECRET);

        const list = await ContentResolver.getInstance().findContent({
            user: attacker,
            bundle: "system",
            entity: "userApiKeys",
        });
        const secrets = list.data.map((row) => (row as IValues).secret);

        expect(secrets).not.toContain(ADMIN_SECRET);
    });
});
