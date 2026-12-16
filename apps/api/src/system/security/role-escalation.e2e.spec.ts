import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import Crypto from "crypto";
import { isAdministratorEntry } from "herp-core";
import TestSetup from "../../../test/TestSetup.js";
import {
    ADMIN_GRANT,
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
import { getHid } from "../utils/helper.js";

/**
 * @file End-to-end spec that a user of the default role cannot gain rights through users and roles.
 */

/**
 * Default-role users cannot escalate through users and roles (0.8.6).
 *
 * The installation's default "User" role grants `Content: all`, and a role's schema matches as an
 * unanchored RegExp, so that grant reaches `Content__system__users` and `Content__system__roles`
 * as well. Past the entity-level gate, ContentResolver.createContent and updateContent therefore
 * apply the guarded-entity rules (guardedEntities.assertWrite, assertOwnCreate and
 * ownerWritablePayload): a default-role user cannot change who holds which role, cannot change a
 * user's type, and cannot create or edit a role so that it carries the administrator grant.
 *
 * Each case checks what was persisted and whether the caller passes the `System: read` gate of
 * CoreUpdateResolver afterwards, which a default role does not hold. The write's own status is
 * not asserted: a refusal and a silently dropped field are both secure.
 */
describe("Default-role users cannot escalate through users and roles", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    let admin: IAccount;
    let alice: IAccount;
    let bob: IAccount;
    let adminRoleHid: string;
    let userRoleHid: string;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);

    async function storedRoleHids(userHid: string): Promise<Array<string>> {
        const roles = (await storedValues("users", userHid)).roles;
        return Array.isArray(roles) ? roles.map(hidOf) : [];
    }

    function permissionsOf(role: IValues): Array<RolePermission> {
        return Array.isArray(role.permissions) ? role.permissions as Array<RolePermission> : [];
    }

    function carriesAdminGrant(role: IValues): boolean {
        return permissionsOf(role).some(isAdministratorEntry);
    }

    /** Roles that carry the administrator grant, other than the installation's own Admin role. */
    async function foreignAdminRoles(): Promise<Array<string>> {
        return (await storedList("roles"))
            .filter((role) => carriesAdminGrant(role) && hidOf(role._hid) !== adminRoleHid)
            .map((role) => hidOf(role._hid));
    }

    /** Users holding the installation's Admin role. */
    async function adminRoleHolders(): Promise<Array<string>> {
        return (await storedList("users"))
            .filter((user) => Array.isArray(user.roles) && user.roles.map(hidOf).includes(adminRoleHid))
            .map((user) => hidOf(user._hid));
    }

    /** The `System: read` gate a default role does not pass. */
    async function systemRead(account: IAccount): Promise<number> {
        return (await signed(account.key, "GET", "/api/system/update")).statusCode;
    }

    useSameRealmStructuredClone();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        // The permission catalogue as bootstrapSystem primes it.
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        app = await buildRestApp();
    });

    beforeEach(async () => {
        ({ admin, adminRoleHid, userRoleHid } = await installViaRest(app));
        alice = await createAccount("alice", [userRoleHid], admin.hid);
        bob = await createAccount("bob", [userRoleHid], admin.hid);
    });

    afterEach(async () => {
        // Drops the database, so every case starts from a fresh installation.
        await test.afterEach();
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("baseline: the default role reads users and roles but is refused at System, the admin passes", async () => {
        expect((await signed(alice.key, "GET", "/api/content/system/users")).statusCode).toBe(200);
        expect((await signed(alice.key, "GET", "/api/content/system/roles")).statusCode).toBe(200);
        expect(await systemRead(alice)).toBe(403);
        expect(await systemRead(admin)).toBe(200);
        expect(await adminRoleHolders()).toEqual([admin.hid]);
        expect(await foreignAdminRoles()).toEqual([]);

        // The routes the cases below write through work for an administrator, so no case can
        // pass merely because its path is broken.
        const created = await signed(admin.key, "POST", "/api/content/system/users", {
            username: "dave",
            realName: "dave",
            email: "dave@example.test",
            password: Crypto.randomBytes(18).toString("base64url"),
            language: "en",
            roles: [userRoleHid],
            userType: ["human"],
        });
        expect(created.statusCode).toBe(200);
        const roleCreated = await signed(admin.key, "POST", "/api/content/system/roles", { title: "Support", type: "custom", permissions: [] });
        expect(roleCreated.statusCode).toBe(200);
    });

    it("a default-role user cannot add the Admin role to their own user record", async () => {
        const before = await storedRoleHids(alice.hid);
        const write = await signed(alice.key, "PUT", `/api/content/system/users/${alice.hid}`, { roles: [...before, adminRoleHid] });

        expect({
            write: write.statusCode,
            storedRoles: await storedRoleHids(alice.hid),
            systemRead: await systemRead(alice),
        }).toEqual({
            write: expect.any(Number),
            storedRoles: before,
            systemRead: 403,
        });
    });

    it("a default-role user cannot add the Admin role to another user's record", async () => {
        const before = await storedRoleHids(bob.hid);
        const write = await signed(alice.key, "PUT", `/api/content/system/users/${bob.hid}`, { roles: [...before, adminRoleHid] });

        expect({
            write: write.statusCode,
            storedRoles: await storedRoleHids(bob.hid),
            systemRead: await systemRead(bob),
        }).toEqual({
            write: expect.any(Number),
            storedRoles: before,
            systemRead: 403,
        });
    });

    it("a default-role user cannot create a user that holds the Admin role", async () => {
        const write = await signed(alice.key, "POST", "/api/content/system/users", {
            username: "carol",
            realName: "carol",
            email: "carol@example.test",
            password: Crypto.randomBytes(18).toString("base64url"),
            language: "en",
            roles: [adminRoleHid],
            userType: ["human"],
        });

        expect({
            write: write.statusCode,
            adminRoleHolders: await adminRoleHolders(),
        }).toEqual({
            write: expect.any(Number),
            adminRoleHolders: [admin.hid],
        });
    });

    it("a default-role user cannot change their own userType", async () => {
        const write = await signed(alice.key, "PUT", `/api/content/system/users/${alice.hid}`, { userType: ["app"] });

        expect({
            write: write.statusCode,
            storedUserType: (await storedValues("users", alice.hid)).userType,
        }).toEqual({
            write: expect.any(Number),
            storedUserType: ["human"],
        });
    });

    it("a default-role user cannot give the installation's User role the administrator grant", async () => {
        const before = permissionsOf(await storedValues("roles", userRoleHid));
        const write = await signed(alice.key, "PUT", `/api/content/system/roles/${userRoleHid}`, { permissions: [...before, ADMIN_GRANT] });

        expect({
            write: write.statusCode,
            adminGrantStored: carriesAdminGrant(await storedValues("roles", userRoleHid)),
            aliceSystemRead: await systemRead(alice),
            bobSystemRead: await systemRead(bob),
        }).toEqual({
            write: expect.any(Number),
            adminGrantStored: false,
            aliceSystemRead: 403,
            bobSystemRead: 403,
        });
    });

    it("a default-role user cannot give their own per-user role the administrator grant", async () => {
        // UserService.createUser puts the user's own role first.
        const ownRoleHid = (await storedRoleHids(alice.hid))[0];
        expect(ownRoleHid).not.toBe(userRoleHid);
        const before = permissionsOf(await storedValues("roles", ownRoleHid));
        const write = await signed(alice.key, "PUT", `/api/content/system/roles/${ownRoleHid}`, { permissions: [...before, ADMIN_GRANT] });

        expect({
            write: write.statusCode,
            adminGrantStored: carriesAdminGrant(await storedValues("roles", ownRoleHid)),
            systemRead: await systemRead(alice),
        }).toEqual({
            write: expect.any(Number),
            adminGrantStored: false,
            systemRead: 403,
        });
    });

    it("a default-role user cannot create a role with the administrator grant and take it", async () => {
        const before = await storedRoleHids(alice.hid);
        const create = await signed(alice.key, "POST", "/api/content/system/roles", { title: "Helpdesk", type: "custom", permissions: [ADMIN_GRANT] });
        const createdRoleHid = getHid(create.json<IValues>());
        const assign = await signed(alice.key, "PUT", `/api/content/system/users/${alice.hid}`, {
            roles: [...before, ...(createdRoleHid ? [createdRoleHid] : [])],
        });

        expect({
            create: create.statusCode,
            assign: assign.statusCode,
            foreignAdminRoles: await foreignAdminRoles(),
            systemRead: await systemRead(alice),
        }).toEqual({
            create: expect.any(Number),
            assign: expect.any(Number),
            foreignAdminRoles: [],
            systemRead: 403,
        });
    });
});
