import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IRecordCapabilities, ITimelineEntry } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { IVersion } from "../versions/VersionService.js";
import type { SearchCommonQuery } from "../search/SearchService.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import { jest } from "@jest/globals";
import { REVEAL_ONCE_KEY, hidHex } from "herp-types";
import _ from "lodash";
import TestSetup from "../../../test/TestSetup.js";
import {
    ADMIN_GRANT,
    apiKeyHid,
    buildRestApp,
    createAccount,
    hidOf,
    installViaRest,
    signedInject,
    storedList,
    storedValues,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import ContentService from "../content/ContentService.js";
import PermissionService from "../permissions/PermissionService.js";
import UserService from "../user/UserService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { getHid } from "../utils/helper.js";
import EntityService from "../entities/EntityService.js";
import SearchService from "../search/SearchService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import TimelineConfigService from "../timelines/TimelineConfigService.js";
import VersionService from "../versions/VersionService.js";

/**
 * @file End-to-end tests over REST of the guarded system entities. These are users, roles, tenants,
 * api keys and device sessions. They check who may read and change them, and what the change
 * history, timelines and search show of them.
 */

const IDENTITY_GRANT: RolePermission = { label: "Identity", type: "allow", schema: "System__identity", actions: ["manage"] };
/**
 * The rights on users an identity manager's role holds itself: the installation's User role
 * updates only the user's own record (updateOwn) and creates and deletes no user.
 */
const USERS_GRANT: RolePermission = { label: "Users", type: "allow", schema: "Content__system__users", actions: ["all"] };
/** The username and email fields of the user entity (UserSystemConfigurations). */
const USERNAME_FIELD = "Field__string.61372d863a3ab42bcec801a5";
const EMAIL_FIELD = "Field__string.607440215a461512f98b1a3c";

/** The part of a form configuration that places its fields. */
interface IProfileForm {
    layouts: Array<{ slots: Array<{ element: { field?: { fieldReference?: string } } }> }>;
}

/**
 * The guarded system entities on the content API (guardedEntities, ContentResolver): users, roles,
 * tenants, api keys and device sessions.
 *
 * A default-role user (the installation's "User" role, `Content: all`) keeps the user directory
 * and edits their own profile, but writes nothing else of identity; api keys and sessions are
 * theirs alone; the secret of a new key is revealed once in the create response; administrators —
 * and holders of the delegable `System__identity: manage` for users, roles and tenants — keep
 * managing.
 */
describe("Guarded system entities on the content API", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    let admin: IAccount;
    let alice: IAccount;
    let bob: IAccount;
    let adminRoleHid: string;
    let userRoleHid: string;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);

    const createUserWithRoles = (name: string, roles: Array<string>): Promise<IAccount> => createAccount(name, roles, admin.hid);

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const created = await signed(admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    function keyPair(response: LightMyRequestResponse): IApiKeyPair {
        const body = response.json<IValues>();
        return { keyId: hidHex(getHid(body)), secret: String(body.secret) };
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        app = await buildRestApp();
    });

    beforeEach(async () => {
        ({ admin, adminRoleHid, userRoleHid } = await installViaRest(app));
        alice = await createUserWithRoles("alice", [userRoleHid]);
        bob = await createUserWithRoles("bob", [userRoleHid]);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("the administrator predicate needs an allowed Special/admin entry", () => {
        const now = new Date();
        const role = (permissions: Array<RolePermission>) => UserService.getInstance().getRoleByData({
            _hid: new HerpId("Content__system__roles").toString(), title: "r", type: "custom", permissions,
            createdBy: admin.hid, updatedBy: admin.hid, createdAt: now, updatedAt: now,
        });
        const permissions = PermissionService.getInstance();
        expect(permissions.isAdministrator([role([ADMIN_GRANT])])).toBe(true);
        expect(permissions.isAdministrator([role([{ ...ADMIN_GRANT, type: "disallow" }])])).toBe(false);
        expect(permissions.isAdministrator([role([{ label: "Override", type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create"] }])])).toBe(false);
        expect(permissions.isAdministrator([role([{ label: "Content", type: "allow", schema: "Content", actions: ["all"] }]), role([ADMIN_GRANT])])).toBe(true);
    });

    it("the permission catalogue offers System__identity: manage, and no installed role holds it", async () => {
        const catalogue = await signed(admin.key, "GET", "/api/permissions");
        expect(catalogue.statusCode).toBe(200);
        const listed = catalogue.json<IListResponse<RolePermission>>().data;
        expect(listed.some((p) => p.schema === "System__identity" && _.isEqual(p.actions, ["manage"]))).toBe(true);
        const roles = await storedList("roles");
        expect(roles.some((r) => (r.permissions as Array<RolePermission>).some((p) => p.schema === "System__identity"))).toBe(false);
    });

    it("a default-role user reads the directory without other users' roles and without password hashes", async () => {
        const list = await signed(alice.key, "GET", "/api/content/system/users");
        expect(list.statusCode).toBe(200);
        const users = list.json<IListResponse<IValues>>().data;
        const own = users.find((user) => hidOf(user._hid) === alice.hid);
        const other = users.find((user) => hidOf(user._hid) === bob.hid);
        expect(own?.roles).toBeDefined();
        expect(other).toBeDefined();
        expect(other?.roles).toBeUndefined();
        expect(other?.realName).toBe("bob");
        expect(other?.email).toBe("bob@example.test");
        expect(users.every((user) => user.password === undefined)).toBe(true);

        const byId = await signed(alice.key, "GET", `/api/content/system/users/${bob.hid}`);
        expect(byId.statusCode).toBe(200);
        expect(byId.json<IValues>().roles).toBeUndefined();
        expect(byId.json<IValues & { _can: IRecordCapabilities }>()._can).toEqual({ update: false, delete: false });

        // The administrator keeps every field but the hash.
        const adminView = (await signed(admin.key, "GET", "/api/content/system/users")).json<IListResponse<IValues>>().data;
        expect(adminView.find((user) => hidOf(user._hid) === bob.hid)?.roles).toBeDefined();
        expect(adminView.every((user) => user.password === undefined)).toBe(true);
    });

    it("role permissions are visible to the privileged only", async () => {
        const forAlice = (await signed(alice.key, "GET", "/api/content/system/roles")).json<IListResponse<IValues>>().data;
        expect(forAlice.length).toBeGreaterThan(0);
        expect(forAlice.every((role) => role.permissions === undefined)).toBe(true);
        expect(forAlice.some((role) => role.title === "User")).toBe(true);

        const forAdmin = (await signed(admin.key, "GET", "/api/content/system/roles")).json<IListResponse<IValues>>().data;
        expect(forAdmin.find((role) => role.title === "Admin")?.permissions).toBeDefined();

        // Populated through a user record, too.
        const populated = await signed(alice.key, "GET", `/api/content/system/users/${alice.hid}?populate=roles`);
        expect(populated.statusCode).toBe(200);
        const ownRoles = populated.json<IValues>().roles as Array<IValues | string>;
        expect(ownRoles.length).toBeGreaterThan(0);
        expect(ownRoles.every((role) => typeof role === "string" || role.permissions === undefined)).toBe(true);
    });

    it("a default-role user edits only the profile fields of their own record", async () => {
        const before = await storedValues("users", alice.hid);
        const write = await signed(alice.key, "PUT", `/api/content/system/users/${alice.hid}`, {
            realName: "Alice A.",
            language: "de",
            email: "root@example.test",
            username: "root",
            roles: [adminRoleHid],
            userType: ["app"],
        });
        expect(write.statusCode).toBe(200);
        const after = await storedValues("users", alice.hid);
        expect({ realName: after.realName, language: after.language }).toEqual({ realName: "Alice A.", language: "de" });
        expect({ email: after.email, username: after.username, userType: after.userType, roles: (after.roles as Array<unknown>).map(hidOf) })
            .toEqual({ email: before.email, username: before.username, userType: before.userType, roles: (before.roles as Array<unknown>).map(hidOf) });
    });

    it("a default-role user cannot edit or delete another user, nor create users, roles or tenants", async () => {
        const edit = await signed(alice.key, "PUT", `/api/content/system/users/${bob.hid}`, { realName: "hacked" });
        expect(edit.statusCode).toBe(403);
        expect((await storedValues("users", bob.hid)).realName).toBe("bob");

        expect((await signed(alice.key, "DELETE", `/api/content/system/users/${bob.hid}`)).statusCode).toBe(403);
        expect((await storedValues("users", bob.hid)).deleted).not.toBe(true);

        const usersBefore = (await ContentService.getInstance().get("system", "users", { limit: 1000 })).length;
        const rolesBefore = (await ContentService.getInstance().get("system", "roles", { limit: 1000 })).length;
        const createUser = await signed(alice.key, "POST", "/api/content/system/users", {
            username: "carol", realName: "carol", email: "carol@example.test", password: "irrelevant-123", language: "en", roles: [userRoleHid], userType: ["human"],
        });
        expect(createUser.statusCode).toBe(403);
        expect((await signed(alice.key, "POST", "/api/content/system/roles", { title: "Mine", type: "custom", permissions: [] })).statusCode).toBe(403);
        expect((await signed(alice.key, "POST", "/api/content/system/tenants", { name: "evil", title: "Evil" })).statusCode).toBe(403);
        // A refused user create leaves no orphan personal role behind.
        expect((await ContentService.getInstance().get("system", "users", { limit: 1000 })).length).toBe(usersBefore);
        expect((await ContentService.getInstance().get("system", "roles", { limit: 1000 })).length).toBe(rolesBefore);
    });

    it("a new api key reveals its server-generated secret once, in the create response", async () => {
        const created = await signed(alice.key, "POST", "/api/content/system/userApiKeys", { label: "webdav", secret: "CLIENT-CHOSEN-SECRET" });
        expect(created.statusCode).toBe(200);
        const body = created.json<IValues>();
        expect(body[REVEAL_ONCE_KEY]).toEqual(["secret"]);
        expect(typeof body.secret).toBe("string");
        expect(String(body.secret)).toHaveLength(32);
        expect(body.secret).not.toBe("CLIENT-CHOSEN-SECRET");

        const keyHid = getHid(body);
        const persisted = await storedValues("userApiKeys", keyHid);
        expect(persisted.secret).toBe(body.secret);
        expect(hidOf(persisted.createdBy)).toBe(alice.hid);

        // Later reads never return it, for the owner and the administrator alike.
        expect((await signed(alice.key, "GET", `/api/content/system/userApiKeys/${keyHid}`)).json<IValues>().secret).toBeUndefined();
        expect((await signed(admin.key, "GET", `/api/content/system/userApiKeys/${keyHid}`)).json<IValues>().secret).toBeUndefined();
        const list = (await signed(alice.key, "GET", "/api/content/system/userApiKeys")).json<IListResponse<IValues>>().data;
        expect(list.every((key) => key.secret === undefined && key[REVEAL_ONCE_KEY] === undefined)).toBe(true);

        // The revealed pair authenticates as its owner, who reads their own roles but no hash.
        const info = await signed(keyPair(created), "GET", "/api/users/info");
        expect(info.statusCode).toBe(200);
        const self = info.json<{ user: IValues }>().user;
        expect(hidOf(self._hid)).toBe(alice.hid);
        expect(self.roles).toBeDefined();
        expect(self.password).toBeUndefined();
    });

    it("a default-role user cannot create a key for someone else; an administrator can issue one", async () => {
        const keysBefore = await storedList("userApiKeys");
        const refused = await signed(alice.key, "POST", "/api/content/system/userApiKeys", { label: "as bob", createdBy: bob.hid });
        expect(refused.statusCode).toBe(400);
        expect((await storedList("userApiKeys")).length).toBe(keysBefore.length);

        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const issued = await signed(admin.key, "POST", "/api/content/system/userApiKeys", { label: "for bob", createdBy: bob.hid });
        expect(issued.statusCode).toBe(200);
        expect(issued.json<IValues>()[REVEAL_ONCE_KEY]).toEqual(["secret"]);
        // Issuing credentials that act as someone else leaves a trace in the system log.
        expect(log.mock.calls.map(([entry]) => entry).filter((entry) => entry.category === "permission" && String(entry.message).includes(`for ${bob.hid}`))).toHaveLength(1);
        expect(hidOf((await storedValues("userApiKeys", getHid(issued.json<IValues>()))).createdBy)).toBe(bob.hid);
        const info = await signed(keyPair(issued), "GET", "/api/users/info");
        expect(hidOf(info.json<{ user: IValues }>().user._hid)).toBe(bob.hid);
    });

    // The create form of an api key lets an administrator pick the user it is issued for; the form
    // asks this, and only this, to know whether to offer the choice. createdBy stays locked elsewhere.
    it("tells the api key form whether the viewer may issue keys for other users", async () => {
        const forAdmin = await signed(admin.key, "GET", "/api/users/api-keys/issue-info");
        expect(forAdmin.statusCode).toBe(200);
        expect(forAdmin.json()).toEqual({ issueForOthers: true });
        expect((await signed(alice.key, "GET", "/api/users/api-keys/issue-info")).json()).toEqual({ issueForOthers: false });
    });

    it("keys and device sessions are owner-scoped for default-role users", async () => {
        const bobKeyHid = apiKeyHid(bob.key);
        const aliceKeyHid = apiKeyHid(alice.key);

        const aliceList = (await signed(alice.key, "GET", "/api/content/system/userApiKeys")).json<IListResponse<IValues>>();
        expect(aliceList.data.map((key) => hidOf(key._hid))).toEqual([aliceKeyHid]);
        // A client filter on the owner cannot widen the scope.
        const widened = await signed(alice.key, "GET", `/api/content/system/userApiKeys?filter=${encodeURIComponent(JSON.stringify({ fields: { createdBy: { $eq: bob.hid } } }))}`);
        expect(widened.statusCode).toBe(200);
        expect(widened.json<IListResponse<IValues>>().data.map((key) => hidOf(key._hid))).not.toContain(bobKeyHid);

        const adminList = (await signed(admin.key, "GET", "/api/content/system/userApiKeys")).json<IListResponse<IValues>>();
        expect(adminList.data.map((key) => hidOf(key._hid))).toEqual(expect.arrayContaining([aliceKeyHid, bobKeyHid]));

        const foreign = await signed(alice.key, "GET", `/api/content/system/userApiKeys/${bobKeyHid}`);
        expect(foreign.body === "" || getHid(foreign.json<IValues>()) === "").toBe(true);

        expect((await signed(alice.key, "DELETE", `/api/content/system/userApiKeys/${bobKeyHid}`)).statusCode).toBe(403);
        expect((await signed(bob.key, "GET", "/api/users/info")).statusCode).toBe(200);
        expect((await signed(alice.key, "PUT", `/api/content/system/userApiKeys/${bobKeyHid}`, { label: "mine now" })).statusCode).toBe(403);

        // The owner renames their key; nothing but the label changes.
        const rename = await signed(alice.key, "PUT", `/api/content/system/userApiKeys/${aliceKeyHid}`, { label: "renamed", createdBy: bob.hid });
        expect(rename.statusCode).toBe(200);
        const renamed = await storedValues("userApiKeys", aliceKeyHid);
        expect({ label: renamed.label, owner: hidOf(renamed.createdBy), secret: renamed.secret }).toEqual({ label: "renamed", owner: alice.hid, secret: alice.key.secret });

        // Sessions come from login only.
        const deviceCreate = await signed(alice.key, "POST", "/api/content/system/userDevicesLoggedIn", { device: "x", refreshToken: "y" });
        expect(deviceCreate.statusCode).toBe(403);

        // Bulk editing guarded entities is administration.
        const bulk = await signed(alice.key, "POST", "/api/content/system/userApiKeys/bulk", { hids: [aliceKeyHid], action: "delete", dryRun: true });
        expect([403, 404]).toContain(bulk.statusCode);
    });

    it("System__identity: manage delegates users, roles and tenants, but not other users' keys", async () => {
        const identityRoleHid = await createRole("Identity managers", [IDENTITY_GRANT, USERS_GRANT]);
        const carol = await createUserWithRoles("carol", [userRoleHid, identityRoleHid]);

        const edit = await signed(carol.key, "PUT", `/api/content/system/users/${bob.hid}`, { realName: "Robert" });
        expect(edit.statusCode).toBe(200);
        expect((await storedValues("users", bob.hid)).realName).toBe("Robert");
        const roleCreate = await signed(carol.key, "POST", "/api/content/system/roles", { title: "Support", type: "custom", permissions: [] });
        expect(roleCreate.statusCode).toBe(200);
        const roles = (await signed(carol.key, "GET", "/api/content/system/roles")).json<IListResponse<IValues>>().data;
        expect(roles.find((role) => role.title === "User")?.permissions).toBeDefined();

        const keys = (await signed(carol.key, "GET", "/api/content/system/userApiKeys")).json<IListResponse<IValues>>().data;
        expect(keys.map((key) => hidOf(key.createdBy))).toEqual([carol.hid]);
        expect((await signed(carol.key, "POST", "/api/content/system/userApiKeys", { label: "as bob", createdBy: bob.hid })).statusCode).toBe(400);
    });

    it("a user record lists the fields its viewer may read but not change, which the profile form renders read-only", async () => {
        const capabilities = async (key: IApiKeyPair, hid: string): Promise<IRecordCapabilities> => {
            const response = await signed(key, "GET", `/api/content/system/users/${hid}`);
            expect(response.statusCode).toBe(200);
            return response.json<IValues & { _can: IRecordCapabilities }>()._can;
        };
        const PROFILE = ["realName", "password", "language", "timezone", "avatar"];
        const ADMIN_ONLY = ["email", "username", "roles", "userType"];

        // The profile form shows username and email next to the profile fields.
        const profileForm = SystemConfigurationService.getInstance().getConfigurationsByType("form")
            .find((entry) => entry.configuration._hid === "Form.6acdd5204fe4aa0578ddd6aa")?.configuration as unknown as IProfileForm | undefined;
        const slotFields = (profileForm?.layouts ?? []).flatMap((layout) => layout.slots.map((slot) => slot.element.field?.fieldReference));
        expect(slotFields).toEqual(expect.arrayContaining([USERNAME_FIELD, EMAIL_FIELD]));

        // Their own record: a default-role user may update it, but only the profile fields.
        const own = await capabilities(alice.key, alice.hid);
        expect(own.update).toBe(true);
        expect(own.readOnlyFields).toEqual(expect.arrayContaining(ADMIN_ONLY));
        expect(PROFILE.filter((field) => own.readOnlyFields?.includes(field))).toEqual([]);

        // Another user's record is read-only as a whole; no field list is needed.
        expect(await capabilities(alice.key, bob.hid)).toEqual({ update: false, delete: false });

        // The administrator and an explicit identity manager change every field.
        for (const viewer of [admin.key, (await createUserWithRoles("hank", [userRoleHid, await createRole("Identity", [IDENTITY_GRANT, USERS_GRANT])])).key]) {
            const forPrivileged = await capabilities(viewer, alice.hid);
            expect(forPrivileged.update).toBe(true);
            expect(forPrivileged.readOnlyFields).toBeUndefined();
        }
        expect((await capabilities(admin.key, admin.hid)).readOnlyFields).toBeUndefined();

        // A role's field-level update deny lands in the same list.
        const noLanguage = await createRole("Fixed language", [
            { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
            { label: "Fixed language", type: "disallow", schema: "Content__system__users", fields: ["language"], actions: ["update"] },
        ]);
        const ivan = await createUserWithRoles("ivan", [noLanguage]);
        const ivans = await capabilities(ivan.key, ivan.hid);
        expect(ivans.readOnlyFields).toEqual(expect.arrayContaining(["language", ...ADMIN_ONLY]));
        expect(ivans.readOnlyFields).not.toContain("realName");

        // A deny whose filter reads a value the viewer cannot read is judged on the record as the
        // viewer reads it, like the payload of a save: the list does not tell the hidden language,
        // and it marks no field the server then accepts.
        const hiddenLanguage = await createRole("Hidden language", [
            { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
            { label: "Hidden language", type: "disallow", schema: "Content__system__users", fields: ["language"], actions: ["read"] },
            { label: "Name fixed in German", type: "disallow", schema: "Content__system__users", fields: ["realName"], filter: JSON.stringify({ language: { $eq: "de" } }), actions: ["update"] },
        ]);
        const lists: Array<Array<string> | undefined> = [];
        for (const language of ["en", "de"]) {
            const account = await createUserWithRoles(`hidden-${language}`, [hiddenLanguage]);
            expect((await signed(admin.key, "PUT", `/api/content/system/users/${account.hid}`, { language })).statusCode).toBe(200);
            const body = (await signed(account.key, "GET", `/api/content/system/users/${account.hid}`)).json<IValues & { _can: IRecordCapabilities }>();
            expect(body.language).toBeUndefined();
            lists.push(body._can.readOnlyFields);
            expect((await signed(account.key, "PUT", `/api/content/system/users/${account.hid}`, { realName: `Renamed ${language}` })).statusCode).toBe(200);
            expect((await storedValues("users", account.hid)).realName).toBe(`Renamed ${language}`);
        }
        expect(lists[0]).not.toContain("realName");
        expect(lists[1]).toEqual(lists[0]);
    });

    it("identity management is granted explicitly: System: all no longer writes roles, an explicit System__identity grant does", async () => {
        const broad = await createRole("Operators", [
            { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
            { label: "System", type: "allow", schema: "System", actions: ["all"] },
        ]);
        const frank = await createUserWithRoles("frank", [broad]);
        const rolesBefore = (await ContentService.getInstance().get("system", "roles", { limit: 1000 })).length;
        expect((await signed(frank.key, "POST", "/api/content/system/roles", { title: "Mine", type: "custom", permissions: [ADMIN_GRANT] })).statusCode).toBe(403);
        expect((await ContentService.getInstance().get("system", "roles", { limit: 1000 })).length).toBe(rolesBefore);
        expect((await signed(frank.key, "PUT", `/api/content/system/roles/${userRoleHid}`, { permissions: [ADMIN_GRANT] })).statusCode).toBe(403);
        expect((await signed(frank.key, "PUT", `/api/content/system/users/${bob.hid}`, { realName: "hacked" })).statusCode).toBe(403);
        // On their own record the roles are dropped like any non-profile field.
        expect((await signed(frank.key, "PUT", `/api/content/system/users/${frank.hid}`, { realName: "Frank", roles: [adminRoleHid] })).statusCode).toBe(200);
        const franks = await storedValues("users", frank.hid);
        expect(franks.realName).toBe("Frank");
        expect((franks.roles as Array<unknown>).map(hidOf)).not.toContain(adminRoleHid);

        // An explicit grant, with the action manage or all, does manage identity.
        const explicit = await createRole("Identity (all)", [{ label: "Identity", type: "allow", schema: "System__identity", actions: ["all"] }, USERS_GRANT]);
        const gina = await createUserWithRoles("gina", [userRoleHid, explicit]);
        const created = await signed(gina.key, "POST", "/api/content/system/roles", { title: "Support", type: "custom", permissions: [] });
        expect(created.statusCode).toBe(200);
        expect((await signed(gina.key, "PUT", `/api/content/system/users/${bob.hid}`, { realName: "Robert" })).statusCode).toBe(200);

        // Only the exact entries decide: a grant its own role takes back stays taken back, even
        // next to a broad System grant in another role.
        const revoked = await createRole("Identity (revoked)", [
            { label: "Identity", type: "allow", schema: "System__identity", actions: ["manage"] },
            { label: "No identity", type: "disallow", schema: "System__identity", actions: ["manage"] },
        ]);
        const henry = await createUserWithRoles("henry", [revoked, broad]);
        expect((await signed(henry.key, "POST", "/api/content/system/roles", { title: "Escalate", type: "custom", permissions: [ADMIN_GRANT] })).statusCode).toBe(403);
        expect((await signed(henry.key, "PUT", `/api/content/system/users/${bob.hid}`, { realName: "hacked" })).statusCode).toBe(403);
        expect((await signed(henry.key, "PUT", `/api/content/system/users/${henry.hid}`, { realName: "Henry", roles: [revoked, broad, adminRoleHid] })).statusCode).toBe(200);
        expect(((await storedValues("users", henry.hid)).roles as Array<unknown>).map(hidOf)).not.toContain(adminRoleHid);
    });

    it("nobody learns a hidden value through a filter or a sort", async () => {
        const query = (key: IApiKeyPair, path: string, fields: Record<string, unknown>, sort?: Record<string, 1 | -1>) => signed(key, "GET",
            `${path}?filter=${encodeURIComponent(JSON.stringify({ fields }))}${sort ? `&sort=${encodeURIComponent(JSON.stringify(sort))}` : ""}`);

        // Which users hold the Admin role, which roles grant admin: refused for a default-role
        // user, on the list and on its hid-only variant, inside a logical branch too.
        expect((await query(alice.key, "/api/content/system/users", { roles: { $in: [adminRoleHid] } })).statusCode).toBe(400);
        expect((await query(alice.key, "/api/content/system/users/hids", { roles: { $in: [adminRoleHid] } })).statusCode).toBe(400);
        expect((await query(alice.key, "/api/content/system/users", { $or: [{ realName: { $eq: "bob" } }, { roles: { $in: [adminRoleHid] } }] })).statusCode).toBe(400);
        expect((await query(alice.key, "/api/content/system/roles", { "permissions.fields": { $eq: "admin" } })).statusCode).toBe(400);

        // Credentials are queryable by nobody, administrators included (a password filter value
        // shaped like a bcrypt hash would otherwise reach Mongo verbatim).
        expect((await query(admin.key, "/api/content/system/users", { password: { $regex: "$2b$|^\\$2" } })).statusCode).toBe(400);
        expect((await query(admin.key, "/api/content/system/userApiKeys", { secret: { $regex: "^a" } })).statusCode).toBe(400);

        // The privileged still filter by roles; a sort on a hidden field is dropped, not refused.
        const admins = await query(admin.key, "/api/content/system/users", { roles: { $in: [adminRoleHid] } });
        expect(admins.statusCode).toBe(200);
        expect(admins.json<IListResponse<IValues>>().data.map((user) => hidOf(user._hid))).toEqual([admin.hid]);
        const sorted = await query(alice.key, "/api/content/system/users", { realName: { $eq: "bob" } }, { roles: 1 });
        expect(sorted.statusCode).toBe(200);
        expect(sorted.json<IListResponse<IValues>>().data.map((user) => hidOf(user._hid))).toEqual([bob.hid]);

        // The filter form offers only what the list accepts.
        const offered = async (key: IApiKeyPair) => {
            const response = await signed(key, "GET", "/api/content/system/users/filter-schema");
            expect(response.statusCode).toBe(200);
            return Object.keys(response.json<{ filters: { items: { fields: Record<string, unknown> } } }>().filters.items.fields);
        };
        const forAlice = await offered(alice.key);
        expect(forAlice).toContain("realName");
        expect(forAlice).not.toContain("roles");
        expect(forAlice).not.toContain("password");
        const forAdmin = await offered(admin.key);
        expect(forAdmin).toContain("roles");
        expect(forAdmin).not.toContain("password");
    });

    it("a timeline plug-in shows only the rows and the fields the viewer may read", async () => {
        const keysEntity = getHid(EntityService.getInstance().getEntityByName("system", "userApiKeys")?.values);
        expect(keysEntity).not.toBe("");
        const timeline = { values: { sources: { plugins: [{ entity: keysEntity, parentReferenceField: "createdBy", datetimeField: "createdAt" }] } } };
        jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById")
            .mockReturnValue(timeline as unknown as ReturnType<TimelineConfigService["getTimelineById"]>);
        const feed = async (key: IApiKeyPair, parentHid: string): Promise<Array<ITimelineEntry>> => {
            const response = await signed(key, "GET", `/api/timelines/Timeline.6a16fadff77f06604de51400/feed/${parentHid}`);
            expect(response.statusCode).toBe(200);
            return response.json<IListResponse<ITimelineEntry>>().data;
        };

        // Another user's keys are not there for a default-role user, on that user's record neither:
        // the owner scope narrows the query itself, so a page is cut from rows the viewer may see.
        const reads = jest.spyOn(ContentService.getInstance(), "get");
        expect(await feed(alice.key, bob.hid)).toEqual([]);
        const keyRead = reads.mock.calls.findIndex(([bundle, entity]) => bundle === "system" && entity === "userApiKeys");
        expect(keyRead).toBeGreaterThanOrEqual(0);
        const keyRows = await (reads.mock.results[keyRead].value as Promise<{ data: Array<unknown> }>);
        expect(keyRows.data).toEqual([]);
        reads.mockRestore();
        const own = await feed(alice.key, alice.hid);
        expect(own.map((entry) => getHid(entry.data))).toEqual([apiKeyHid(alice.key)]);
        expect(own[0].data.secret).toBeUndefined();
        const forAdmin = await feed(admin.key, bob.hid);
        expect(forAdmin.map((entry) => getHid(entry.data))).toEqual([apiKeyHid(bob.key)]);
        expect(forAdmin[0].data.secret).toBeUndefined();

        // A field the role denies is masked on the entry as on a read of the row.
        const noLabels = await createRole("No key labels", [
            { label: "Content", type: "allow", schema: "Content", actions: ["all"] },
            { label: "No key labels", type: "disallow", schema: "Content__system__userApiKeys", fields: ["label"], actions: ["read"] },
        ]);
        const dave = await createUserWithRoles("dave", [noLabels]);
        const daveKeys = (await signed(dave.key, "GET", "/api/content/system/userApiKeys")).json<IListResponse<IValues>>().data;
        expect(daveKeys.map((key) => key.label)).toEqual([undefined]);
        const daves = await feed(dave.key, dave.hid);
        expect(daves.map((entry) => getHid(entry.data))).toEqual([apiKeyHid(dave.key)]);
        expect(daves[0].data.label).toBeUndefined();
        expect(daves[0].ts).not.toBe("");

        // Another user's key as the parent: no feed at all.
        expect(await feed(alice.key, apiKeyHid(bob.key))).toEqual([]);
    });

    it("the change history keeps other users' roles, the permissions of roles and others' keys to the privileged", async () => {
        const now = new Date();
        const version = (parent: string, changes: Array<Record<string, unknown>>): IVersion => ({
            _hid: new HerpId("Content__system__versions").toString(),
            parent,
            action: "update",
            changes: JSON.stringify(changes),
            createdBy: admin.hid,
            updatedBy: admin.hid,
            createdAt: now,
            updatedAt: now,
        }) as unknown as IVersion;
        const bobKeyHid = apiKeyHid(bob.key);
        const aliceKeyHid = apiKeyHid(alice.key);
        const history = [
            version(bob.hid, [{ path: "roles", before: [userRoleHid], after: [userRoleHid, adminRoleHid] }, { path: "realName", before: "bob", after: "Robert" }]),
            version(alice.hid, [{ path: "roles.1", before: undefined, after: adminRoleHid }]),
            version(userRoleHid, [{ path: "permissions.0.actions", before: ["read"], after: ["all"] }]),
            version(bobKeyHid, [{ path: "label", before: "bob", after: "renamed" }]),
            version(aliceKeyHid, [{ path: "label", before: "alice", after: "renamed" }]),
        ];
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue(history);
        const read = async (key: IApiKeyPair) => {
            const response = await signed(key, "GET", "/api/versions");
            expect(response.statusCode).toBe(200);
            return new Map(response.json<IListResponse<IVersion>>().data.map((entry) => [entry.parent, JSON.parse(entry.changes) as Array<Record<string, unknown>>]));
        };

        const forAlice = await read(alice.key);
        expect([...forAlice.keys()].sort()).toEqual([alice.hid, aliceKeyHid, bob.hid, userRoleHid].sort());
        expect(forAlice.get(bob.hid)).toEqual([{ path: "roles", redacted: true }, { path: "realName", before: "bob", after: "Robert" }]);
        expect(forAlice.get(alice.hid)).toEqual([{ path: "roles.1", after: adminRoleHid }]);
        expect(forAlice.get(userRoleHid)).toEqual([{ path: "permissions.0.actions", redacted: true }]);

        const forAdmin = await read(admin.key);
        expect(forAdmin.size).toBe(5);
        expect(forAdmin.get(bob.hid)?.[0]).toEqual({ path: "roles", before: [userRoleHid], after: [userRoleHid, adminRoleHid] });

        // A reconstructed role is shaped like a read of the role today.
        const reconstructor = await createRole("Reconstruct", [{ label: "Reconstruct", type: "allow", schema: "Version", actions: ["reconstruct"] }]);
        const erin = await createUserWithRoles("erin", [userRoleHid, reconstructor]);
        jest.spyOn(VersionService.getInstance(), "reconstruct").mockResolvedValue({ _hid: userRoleHid, title: "User", permissions: [{ schema: "Content", actions: ["all"] }] } as unknown as IValues);
        const snapshot = await signed(erin.key, "GET", `/api/versions/${userRoleHid}/reconstruct`);
        expect(snapshot.statusCode).toBe(200);
        expect(snapshot.json<{ data: IValues }>().data.title).toBe("User");
        expect(snapshot.json<{ data: IValues }>().data.permissions).toBeUndefined();
        const foreignKey = await signed(erin.key, "GET", `/api/versions/${bobKeyHid}/reconstruct`);
        expect(foreignKey.statusCode).toBe(200);
        expect(foreignKey.json<{ data?: IValues }>().data).toBeUndefined();
    });

    it("the change history follows the record: none of a record the role may not read, no values of a field it may not read", async () => {
        const createTenant = async (name: string): Promise<string> => {
            const created = await signed(admin.key, "POST", "/api/content/system/tenants", { name, title: `${name} title`, timezone: "Europe/Berlin" });
            expect(created.statusCode).toBe(200);
            return getHid(created.json<IValues>());
        };
        const open = await createTenant("open");
        const closed = await createTenant("closed");
        const historian = await createRole("Historian", [
            { label: "Open tenants", type: "allow", schema: "Content__system__tenants", filter: JSON.stringify({ name: { $eq: "open" } }), actions: ["read"] },
            { label: "No time zones", type: "disallow", schema: "Content__system__tenants", fields: ["timezone"], actions: ["read"] },
            { label: "History", type: "allow", schema: "Version", actions: ["read", "reconstruct"] },
        ]);
        const fiona = await createUserWithRoles("fiona", [historian]);

        const now = new Date();
        const version = (parent: string, changes: Array<Record<string, unknown>>): IVersion => ({
            _hid: new HerpId("Content__system__versions").toString(),
            parent,
            action: "update",
            changes: JSON.stringify(changes),
            createdBy: admin.hid,
            updatedBy: admin.hid,
            createdAt: now,
            updatedAt: now,
        }) as unknown as IVersion;
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([
            version(open, [{ path: "title", before: "Open", after: "Open Ltd" }, { path: "timezone", before: "UTC", after: "Europe/Berlin" }]),
            version(closed, [{ path: "title", before: "Closed", after: "Closed Ltd" }]),
        ]);
        const read = async (key: IApiKeyPair) => {
            const response = await signed(key, "GET", "/api/versions");
            expect(response.statusCode).toBe(200);
            return new Map(response.json<IListResponse<IVersion>>().data.map((entry) => [entry.parent, JSON.parse(entry.changes) as Array<Record<string, unknown>>]));
        };

        const forFiona = await read(fiona.key);
        expect([...forFiona.keys()]).toEqual([open]);
        expect(forFiona.get(open)).toEqual([{ path: "title", before: "Open", after: "Open Ltd" }, { path: "timezone", redacted: true }]);
        const forAdmin = await read(admin.key);
        expect(forAdmin.size).toBe(2);
        expect(forAdmin.get(open)?.[1]).toEqual({ path: "timezone", before: "UTC", after: "Europe/Berlin" });

        // A reconstructed record reads like the record today: no snapshot of a record outside the
        // role's filter, and no value of a field it may not read.
        jest.spyOn(VersionService.getInstance(), "reconstruct").mockImplementation(async (parent: string) => ({ _hid: parent, name: parent === open ? "open" : "closed", title: "Then", timezone: "UTC" }) as unknown as IValues);
        const openSnapshot = await signed(fiona.key, "GET", `/api/versions/${open}/reconstruct`);
        expect(openSnapshot.statusCode).toBe(200);
        expect(openSnapshot.json<{ data: IValues }>().data.title).toBe("Then");
        expect(openSnapshot.json<{ data: IValues }>().data.timezone).toBeUndefined();
        const closedSnapshot = await signed(fiona.key, "GET", `/api/versions/${closed}/reconstruct`);
        expect(closedSnapshot.statusCode).toBe(200);
        expect(closedSnapshot.json<{ data?: IValues }>().data).toBeUndefined();
    });

    it("a search highlights, facets and sorts by no value the viewer cannot read", async () => {
        const engine = jest.spyOn(SearchService.getInstance(), "search").mockResolvedValue({ hits: [], total: 0, page: 1 });
        const search = async (key: IApiKeyPair): Promise<SearchCommonQuery> => {
            const response = await signed(key, "POST", "/api/content/search", {
                types: ["system/users"],
                q: "bob",
                highlight: ["realName", "password", "roles", "createdBy.password", "createdBy.roles", "manager.realName"],
                facets: ["userType", "roles"],
                sort: [{ field: "roles", dir: "asc" }, { field: "realName", dir: "asc" }],
            });
            expect(response.statusCode).toBe(200);
            const [, common] = engine.mock.calls[engine.mock.calls.length - 1];
            return common;
        };

        const forAlice = await search(alice.key);
        expect(forAlice.highlight).toEqual(["realName", "manager.realName"]);
        expect(forAlice.facets).toEqual(["userType"]);
        expect(forAlice.sort).toEqual([{ field: "realName", dir: "asc" }]);

        // Administrators keep roles; credentials stay out of reach for everyone.
        const forAdmin = await search(admin.key);
        expect(forAdmin.highlight).toEqual(["realName", "roles", "createdBy.roles", "manager.realName"]);
        expect(forAdmin.facets).toEqual(["userType", "roles"]);
    });
});
