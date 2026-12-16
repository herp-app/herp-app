import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IBulkDryRunResult, IRecordCapabilities } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { SearchResult } from "../search/SearchEngine.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import { jest } from "@jest/globals";
import { OWN_ACTIONS } from "herp-core";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import {
    buildRestApp,
    createAccount,
    hidOf,
    installViaRest,
    signedInject,
    storedList,
    storedValues,
    useSameRealmStructuredClone,
} from "../../../test/restHarness.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import CommentResolver from "../../resolvers/CommentResolver.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import ContentService from "../content/ContentService.js";
import PermissionService from "../permissions/PermissionService.js";
import IndexerService from "../search/IndexerService.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import { indexNameFor } from "../search/searchDocument.js";
import UserService from "../user/UserService.js";
import { getHid } from "../utils/helper.js";

/**
 * @file End-to-end spec of the own permissions (readOwn, updateOwn) on the content API.
 */

const USERS = "/api/content/system/users";
const NOTES = "/api/content/crm/notes";

const bundle = ConfigurationGenerator.bundles.bundle({ name: "crm" });
/** A plain, search-enabled content type: its records are owned by their creator (`createdBy`). */
const notes = {
    ...ConfigurationGenerator.entities.entity({
        numberOfFields: 0,
        name: "notes",
        bundle: bundle._hid.toString(),
        fields: [
            { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            { ...ConfigurationGenerator.fields.fieldString(), name: "state", optional: true },
        ],
    }),
    search: { enabled: true },
};

/**
 * Own permission actions (readOwn, updateOwn, deleteOwn) on the content API: a grant of one acts
 * like its base action on the records the user owns — on a user record the record itself, on any
 * other content the record's creator — and on no other record. The installation's User role reads
 * every user and edits its own profile only; the guard keeps an owner to the profile fields.
 */
describe("Own permissions on the content API", () => {

    const test = new TestSetup();
    const engine = new InMemorySearchAdapter();
    let app: FastifyInstance;

    let admin: IAccount;
    let userRoleHid: string;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const created = await signed(admin.key, "POST", "/api/content/system/roles", { title, type: "custom", permissions });
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    const createUserWithRoles = (name: string, roles: Array<string>): Promise<IAccount> => createAccount(name, roles, admin.hid);

    async function createNote(account: IAccount, values: IValues): Promise<string> {
        const created = await signed(account.key, "POST", NOTES, values);
        expect(created.statusCode).toBe(200);
        return getHid(created.json<IValues>());
    }

    function listed(response: LightMyRequestResponse): Array<string> {
        expect(response.statusCode).toBe(200);
        return response.json<IListResponse<IValues>>().data.map((record) => hidOf(record._hid));
    }

    async function eventually(what: string, done: () => Promise<boolean>): Promise<void> {
        const deadline = Date.now() + 10_000;
        while (!(await done())) {
            if (Date.now() > deadline) {
                throw new Error(`Timed out waiting for ${what}`);
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(notes);
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        CommentResolver.getInstance();
        setSearchEngine(engine);
        IndexerService.getInstance().init();
        app = await buildRestApp();
    });

    beforeEach(async () => {
        ({ admin, userRoleHid } = await installViaRest(app));
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        setSearchEngine(undefined);
        await test.afterAll();
    });

    it("the permission catalogue offers the own actions on content, and on no field", async () => {
        const own = Object.keys(OWN_ACTIONS);
        const catalogue = (await signed(admin.key, "GET", "/api/permissions")).json<IListResponse<RolePermission>>().data;
        const offers = (schema: string) => catalogue.filter((entry) => entry.schema === schema && !entry.fields?.length);

        for (const schema of ["Content", "Content__crm", "Content__crm__notes", "Content__system__users"]) {
            expect([schema, offers(schema).some((entry) => own.every((action) => entry.actions.includes(action)))]).toEqual([schema, true]);
        }
        expect(catalogue.filter((entry) => entry.fields?.length && entry.actions.some((action) => own.includes(action)))).toEqual([]);
    });

    describe("a role holding readOwn and updateOwn on users", () => {
        let carol: IAccount;
        let bob: IAccount;

        beforeEach(async () => {
            const profileOnly = await createRole("Profile only", [
                { label: "Own profile", type: "allow", schema: "Content__system__users", actions: ["readOwn", "updateOwn"] },
            ]);
            carol = await createUserWithRoles("carol", [profileOnly]);
            bob = await createUserWithRoles("bob", [userRoleHid]);
        });

        it("reads the own record, and no other user's", async () => {
            const own = await signed(carol.key, "GET", `${USERS}/${carol.hid}`);
            expect(own.statusCode).toBe(200);
            expect(hidOf(own.json<IValues>()._hid)).toBe(carol.hid);
            expect(own.json<IValues>().realName).toBe("carol");

            expect((await signed(carol.key, "GET", `${USERS}/${bob.hid}`)).statusCode).toBe(403);
        });

        it("lists the own record only, and a filter on another user cannot widen that", async () => {
            expect(listed(await signed(carol.key, "GET", USERS))).toEqual([carol.hid]);
            const widened = await signed(carol.key, "GET", `${USERS}?filter=${encodeURIComponent(JSON.stringify({ fields: { _hid: { $in: [bob.hid, carol.hid] } } }))}`);
            expect(listed(widened)).toEqual([carol.hid]);
        });

        it("saves the own profile, with the identity fields read-only", async () => {
            const capabilities = (await signed(carol.key, "GET", `${USERS}/${carol.hid}`)).json<IValues & { _can: IRecordCapabilities }>()._can;
            expect(capabilities.update).toBe(true);
            expect(capabilities.delete).toBe(false);
            expect(capabilities.readOnlyFields).toEqual(expect.arrayContaining(["email", "username", "roles", "userType"]));
            expect(capabilities.readOnlyFields).not.toContain("realName");

            const before = await storedValues("users", carol.hid);
            const write = await signed(carol.key, "PUT", `${USERS}/${carol.hid}`, { realName: "Carol C.", email: "root@example.test" });
            expect(write.statusCode).toBe(200);
            const after = await storedValues("users", carol.hid);
            expect({ realName: after.realName, email: after.email }).toEqual({ realName: "Carol C.", email: before.email });
        });

        it("is refused another user's update", async () => {
            expect((await signed(carol.key, "PUT", `${USERS}/${bob.hid}`, { realName: "hacked" })).statusCode).toBe(403);
            expect((await storedValues("users", bob.hid)).realName).toBe("bob");
        });
    });

    describe("the installation's User role", () => {
        let alice: IAccount;
        let bob: IAccount;

        beforeEach(async () => {
            alice = await createUserWithRoles("alice", [userRoleHid]);
            bob = await createUserWithRoles("bob", [userRoleHid]);
        });

        it("reads every user, updates only the own record and creates or deletes no user", async () => {
            // The checker on the role as the installation stored it, apart from the guard.
            const roles = await (await UserService.getInstance().getUserById(alice.hid)).getRoles();
            const check = (schema: string, action: string) => PermissionService.getInstance().permission(
                PermissionService.getInstance().createPermission({ label: `${schema} ${action}`, type: "allow", schema, actions: [action] }),
                roles,
                { userHid: alice.hid },
            );
            const users = "Content__system__users";
            const own = await storedValues("users", alice.hid);
            const other = await storedValues("users", bob.hid);

            const read = check(users, "read");
            expect([read.hasAccess(), read.fullAccess, read.hasAccessStrict(other), read.getFilter()]).toEqual([true, true, true, { fields: {} }]);
            const update = check(users, "update");
            expect([update.hasAccessStrict(own), update.hasAccessStrict(other), update.getFilter()]).toEqual([true, false, { fields: { _hid: { $eq: alice.hid } } }]);
            expect([check(users, "create").hasAccess() === true, check(users, "delete").hasAccess() === true]).toEqual([false, false]);
            // Every other content type keeps `Content: all`.
            const notesUpdate = check("Content__crm__notes", "update");
            expect([notesUpdate.hasAccess(), notesUpdate.fullAccess]).toEqual([true, true]);
        });

        it("lists every user and updates the own profile, but no other user", async () => {
            expect(listed(await signed(alice.key, "GET", USERS))).toEqual(expect.arrayContaining([admin.hid, alice.hid, bob.hid]));

            expect((await signed(alice.key, "PUT", `${USERS}/${alice.hid}`, { realName: "Alice A." })).statusCode).toBe(200);
            expect((await storedValues("users", alice.hid)).realName).toBe("Alice A.");

            expect((await signed(alice.key, "PUT", `${USERS}/${bob.hid}`, { realName: "hacked" })).statusCode).toBe(403);
            expect((await signed(alice.key, "DELETE", `${USERS}/${bob.hid}`)).statusCode).toBe(403);
            const usersBefore = (await storedList("users")).length;
            const created = await signed(alice.key, "POST", USERS, {
                username: "mallory", realName: "mallory", email: "mallory@example.test", password: "irrelevant-123", language: "en", roles: [userRoleHid], userType: ["human"],
            });
            expect(created.statusCode).toBe(403);
            expect((await storedList("users")).length).toBe(usersBefore);
            expect((await storedValues("users", bob.hid)).realName).toBe("bob");
        });

        it("still lets the administrator, who holds it too, create users", async () => {
            expect(admin.roles).toContain(userRoleHid);
            const created = await signed(admin.key, "POST", USERS, {
                username: "dave", realName: "dave", email: "dave@example.test", password: "irrelevant-123", language: "en", roles: [userRoleHid], userType: ["human"],
            });
            expect(created.statusCode).toBe(200);
            expect(created.json<IValues>().realName).toBe("dave");
        });
    });

    describe("own grants on a content type", () => {
        let dave: IAccount;
        let erin: IAccount;
        let daves: string;
        let erins: string;

        beforeEach(async () => {
            const ownNotes = await createRole("Own notes", [
                { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn", "updateOwn", "deleteOwn"] },
            ]);
            dave = await createUserWithRoles("dave", [ownNotes]);
            erin = await createUserWithRoles("erin", [ownNotes]);
            daves = await createNote(dave, { title: "Note of Dave" });
            erins = await createNote(erin, { title: "Note of Erin" });
        });

        it("lists only the own rows, also when a client filter names someone else's", async () => {
            const list = await signed(dave.key, "GET", NOTES);
            expect(listed(list)).toEqual([daves]);
            expect(list.json<IListResponse<IValues>>().length).toBe(1);

            const others = await signed(dave.key, "GET", `${NOTES}?filter=${encodeURIComponent(JSON.stringify({ fields: { createdBy: { $eq: erin.hid } } }))}`);
            expect(listed(others)).toEqual([]);
            const either = await signed(dave.key, "GET", `${NOTES}?filter=${encodeURIComponent(JSON.stringify({ fields: { $or: [{ title: { $eq: "Note of Erin" } }, { title: { $eq: "Note of Dave" } }] } }))}`);
            expect(listed(either)).toEqual([daves]);
        });

        it("finds only the own rows in search", async () => {
            await eventually("both notes in the search index", async () => {
                const indexed = await engine.search(indexNameFor("crm", "notes"), { limit: 100 }).catch(() => undefined);
                const hids = (indexed?.hits ?? []).map((hit) => hit._hid);
                return hids.includes(daves) && hids.includes(erins);
            });
            const response = await signed(dave.key, "POST", "/api/content/search", { types: ["crm/notes"] });
            expect(response.statusCode).toBe(200);
            const hits = response.json<SearchResult>().hits.map((hit) => hit._hid);
            expect(hits).toContain(daves);
            expect(hits).not.toContain(erins);
        });

        it("reads, updates and deletes the own rows, and no other", async () => {
            expect((await signed(dave.key, "GET", `${NOTES}/${daves}`)).statusCode).toBe(200);
            expect((await signed(dave.key, "GET", `${NOTES}/${erins}`)).statusCode).toBe(403);

            expect((await signed(dave.key, "PUT", `${NOTES}/${daves}`, { title: "Note of Dave, edited" })).statusCode).toBe(200);
            expect((await signed(dave.key, "PUT", `${NOTES}/${erins}`, { title: "hacked" })).statusCode).toBe(403);
            expect((await storedNote(erins)).title).toBe("Note of Erin");

            expect((await signed(dave.key, "DELETE", `${NOTES}/${erins}`)).statusCode).toBe(403);
            expect((await storedNote(erins)).deleted).not.toBe(true);
            expect((await signed(dave.key, "DELETE", `${NOTES}/${daves}`)).statusCode).toBe(200);
            expect((await storedNote(daves)).deleted).toBe(true);
        });

        it("keeps the owner of a row: an update neither hands it over nor takes it", async () => {
            expect((await signed(dave.key, "PUT", `${NOTES}/${daves}`, { title: "Handed over", createdBy: erin.hid })).statusCode).toBe(200);
            expect(hidOf((await storedNote(daves)).createdBy)).toBe(dave.hid);

            // Updating every note does not make someone else's note readable through readOwn.
            const editor = await createRole("Note editor", [
                { label: "Notes", type: "allow", schema: "Content__crm__notes", actions: ["update", "readOwn"] },
            ]);
            const hank = await createUserWithRoles("hank", [editor]);
            expect((await signed(hank.key, "PUT", `${NOTES}/${erins}`, { createdBy: hank.hid })).statusCode).toBe(200);
            expect(hidOf((await storedNote(erins)).createdBy)).toBe(erin.hid);
            expect((await signed(hank.key, "GET", `${NOTES}/${erins}`)).statusCode).toBe(403);
        });

        it("an own grant carrying a filter of its own needs both", async () => {
            const openOnly = await createRole("Own open notes", [
                { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn"] },
                { label: "Own open notes", type: "allow", schema: "Content__crm__notes", actions: ["updateOwn"], filter: JSON.stringify({ state: { $eq: "open" } }) },
            ]);
            const frank = await createUserWithRoles("frank", [openOnly]);
            const open = await createNote(frank, { title: "Open", state: "open" });
            const done = await createNote(frank, { title: "Done", state: "done" });
            const erinsOpen = await createNote(erin, { title: "Open note of Erin", state: "open" });

            expect((await signed(frank.key, "PUT", `${NOTES}/${open}`, { title: "Open, edited" })).statusCode).toBe(200);
            expect((await signed(frank.key, "PUT", `${NOTES}/${done}`, { title: "Done, edited" })).statusCode).toBe(403);
            expect((await signed(frank.key, "PUT", `${NOTES}/${erinsOpen}`, { title: "hacked" })).statusCode).toBe(403);
        });

        it("narrows the own rows by a filtered disallow, whichever entry the role lists first", async () => {
            const secretDenied: RolePermission = { label: "No secret notes", type: "disallow", schema: "Content__crm__notes", actions: ["read"], filter: JSON.stringify({ state: { $eq: "secret" } }) };
            const own: RolePermission = { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn"] };
            const erinsOpen = await createNote(erin, { title: "Open note of Erin", state: "open" });

            for (const [name, permissions] of [["gus", [own, secretDenied]], ["hana", [secretDenied, own]]] as Array<[string, Array<RolePermission>]>) {
                const account = await createUserWithRoles(name, [await createRole(`Own but not secret (${name})`, permissions)]);
                const open = await createNote(account, { title: "Open", state: "open" });
                // Created open, as a secret note's create answers nothing to its creator, then made secret.
                const secret = await createNote(account, { title: "Secret", state: "open" });
                expect((await signed(admin.key, "PUT", `${NOTES}/${secret}`, { state: "secret" })).statusCode).toBe(200);

                expect(listed(await signed(account.key, "GET", NOTES))).toEqual([open]);
                expect((await signed(account.key, "GET", `${NOTES}/${open}`)).statusCode).toBe(200);
                expect((await signed(account.key, "GET", `${NOTES}/${secret}`)).statusCode).toBe(403);
                expect((await signed(account.key, "GET", `${NOTES}/${erinsOpen}`)).statusCode).toBe(403);
            }
        });

        it("previews a bulk edit of the rows the user may change and read only, and never of the owner field", async () => {
            const ownBulk = await createRole("Own notes in bulk", [
                { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn", "updateOwn", "deleteOwn", "bulkOperations"] },
            ]);
            const ivy = await createUserWithRoles("ivy", [ownBulk]);
            const ivys = await createNote(ivy, { title: "Note of Ivy" });
            const setTitle = [{ field: "title", operation: "set", value: "Renamed" }];

            const preview = await signed(ivy.key, "POST", `${NOTES}/bulk`, { hids: [ivys, erins], dryRun: true, operations: setTitle });
            expect(preview.statusCode).toBe(200);
            const result = preview.json<IBulkDryRunResult>();
            expect(result.data.map((record) => [hidOf(record._hid), record.title])).toEqual([[ivys, "Renamed"]]);
            expect(result.errors.map((error) => error.hid)).toEqual([erins]);
            expect(preview.body).not.toContain("Note of Erin");

            // Setting the owner to oneself would show someone else's row after the change: refused.
            for (const dryRun of [true, false]) {
                const takeover = await signed(ivy.key, "POST", `${NOTES}/bulk`, { hids: [erins], dryRun, operations: [{ field: "createdBy", operation: "set", value: ivy.hid }] });
                expect(takeover.statusCode).toBe(400);
                expect(takeover.body).not.toContain("Note of Erin");
            }
            expect(hidOf((await storedNote(erins)).createdBy)).toBe(erin.hid);

            // Updating every note in bulk previews someone else's row without its values.
            const editor = await createRole("Bulk note editor", [
                { label: "Notes", type: "allow", schema: "Content__crm__notes", actions: ["update", "readOwn", "bulkOperations"] },
            ]);
            const jo = await createUserWithRoles("jo", [editor]);
            const blind = await signed(jo.key, "POST", `${NOTES}/bulk`, { hids: [erins], dryRun: true, operations: setTitle });
            expect(blind.statusCode).toBe(200);
            const blindResult = blind.json<IBulkDryRunResult>();
            expect(blindResult.errors).toEqual([]);
            expect(blindResult.data).toEqual([{}]);
            expect(blindResult.changes[erins].title).toEqual({ before: null, after: null });
            expect(blind.body).not.toContain("Note of Erin");
        });

        it("shows and takes comments on the own rows only", async () => {
            const commenting = await createRole("Own notes with comments", [
                { label: "Own notes", type: "allow", schema: "Content__crm__notes", actions: ["create", "readOwn", "updateOwn", "deleteOwn"] },
                { label: "Comments", type: "allow", schema: "Comment", actions: ["all"] },
            ]);
            const kim = await createUserWithRoles("kim", [commenting]);
            const lou = await createUserWithRoles("lou", [commenting]);
            const kims = await createNote(kim, { title: "Note of Kim" });
            const lous = await createNote(lou, { title: "Note of Lou" });
            const commentsOn = (hid: string) => `/api/comments?filter=${encodeURIComponent(JSON.stringify({ fields: { parent: { $eq: hid } } }))}`;

            expect((await signed(lou.key, "POST", `/api/comments/${lous}`, { body: "Comment of Lou" })).statusCode).toBe(200);
            expect((await signed(kim.key, "POST", `/api/comments/${kims}`, { body: "Comment of Kim" })).statusCode).toBe(200);

            const onLous = await signed(kim.key, "GET", commentsOn(lous));
            expect(onLous.statusCode).toBe(200);
            expect(onLous.json<IListResponse<IValues>>().data).toEqual([]);
            expect((await signed(kim.key, "POST", `/api/comments/${lous}`, { body: "Kim on Lou's note" })).statusCode).toBe(403);

            const onKims = (await signed(kim.key, "GET", commentsOn(kims))).json<IListResponse<IValues>>().data;
            expect(onKims.map((comment) => comment.body)).toEqual(["Comment of Kim"]);
            expect((await signed(lou.key, "GET", commentsOn(lous))).json<IListResponse<IValues>>().data.map((comment) => comment.body)).toEqual(["Comment of Lou"]);
        });

        it("leaves a role without own grants as it was", async () => {
            const allNotes = await createRole("All notes", [{ label: "Notes", type: "allow", schema: "Content__crm__notes", actions: ["all"] }]);
            const gina = await createUserWithRoles("gina", [allNotes]);

            expect(listed(await signed(gina.key, "GET", NOTES))).toEqual(expect.arrayContaining([daves, erins]));
            expect((await signed(gina.key, "PUT", `${NOTES}/${erins}`, { title: "Edited by Gina" })).statusCode).toBe(200);
        });

        it("counts for nobody without a user: a checker made without one reaches no row", async () => {
            const roles = await (await UserService.getInstance().getUserById(dave.hid)).getRoles();
            const read = PermissionService.getInstance().createPermission({ label: "Notes read", type: "allow", schema: "Content__crm__notes", actions: ["read"] });
            const row = await storedNote(daves);

            const forNobody = PermissionService.getInstance().permission(read, roles);
            expect(forNobody.hasAccess()).toBeFalsy();
            expect(forNobody.hasAccessStrict(row)).toBe(false);
            expect(PermissionService.getInstance().permission(read, roles, { userHid: dave.hid }).hasAccessStrict(row)).toBe(true);
        });
    });

    /** A note as stored, read past every permission. */
    async function storedNote(hid: string): Promise<IValues> {
        const content = await ContentService.getInstance().getByNameAndId({ bundle: "crm", entity: "notes", id: hid });
        return content.cloneValues();
    }
});
