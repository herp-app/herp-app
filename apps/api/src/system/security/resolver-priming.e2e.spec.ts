import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { GuardedType } from "../permissions/guardedTypes.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import {
    ADMIN_GRANT,
    SYSTEM_BUNDLE,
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
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import ContentService from "../content/ContentService.js";
import PermissionService from "../permissions/PermissionService.js";
import { GUARDED_TYPES } from "../permissions/guardedTypes.js";
import Resolver from "../resolver/Resolver.js";
import { ValidationMode } from "../schemas/ISchema.js";
import userDevicesLoggedInSystemConfiguration from "../user/UserDevicesLoggedInSystemConfigurations.js";
import UserService from "../user/UserService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { getHid } from "../utils/helper.js";
import { hidHex, parseContentType } from "herp-types";

/**
 * @file End-to-end tests of the Resolver cache. A payload or a filter that embeds a guarded record,
 * such as a forged role, must not put it into the cache. Only the database and server code may.
 */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const FORGED_TITLE = "Forged administrator";
const FORGED_MARK = "Forged";

/** Per guarded type, the field a forged copy of a stored record changes. */
const FORGED_FIELD: Record<GuardedType, string> = {
    Content__system__users: "realName",
    Content__system__roles: "title",
    Content__system__tenants: "title",
    Content__system__userApiKeys: "label",
    Content__system__userDevicesLoggedIn: "device",
};

/**
 * Request payloads never seed the Resolver cache with guarded records (0.8.6).
 *
 * Reference fields accept a populated `{_hid, …}` object in place of a hid and stage it in the
 * shared Resolver cache (Resolver.primeRaw, primeCache), so the next `resolve` of that hid builds
 * the object instead of reading the database. `User.getRoles()` resolves every role hid through
 * that cache: were roles staged that way, a caller who may write any content with a reference
 * field could embed a forged copy of another user's role — the same hid, the administrator grant
 * added — and that user would be an administrator from their next request on.
 *
 * Users, roles, api keys, device sessions and tenants (GUARDED_TYPES) therefore enter the cache
 * only from the database, whatever a payload or a filter embeds; a built instance primed by server
 * code is still cached. The caches are cleared before each probe, so the victim's role is not
 * already cached from an earlier read.
 */
describe("Request payloads never seed the Resolver cache with guarded records", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    const shopBundle = ConfigurationGenerator.bundles.bundle({ name: "shop" });
    const ordersEntity = ConfigurationGenerator.entities.entity({ name: "orders", bundle: shopBundle._hid.toString(), numberOfFields: 0 });
    // A list of role references, modelled like users.roles.
    const approvers: IFieldMultiple = {
        _hid: new HerpId("Field__multiple").toString(),
        bundle: SYSTEM_BUNDLE,
        fieldType: "multiple",
        type: "field",
        name: "approvers",
        label: "Approvers",
        optional: true,
        items: { ...ConfigurationGenerator.fields.fieldReference({ type: "Content__system__roles" }), name: "items" },
    };

    // Both on the installation's default "User" role (`Content: all`), each with a personal role.
    let victim: IAccount;
    let attacker: IAccount;
    /** A stored record of every guarded type. */
    let guardedRecords: Record<GuardedType, string>;

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);

    /**
     * Complete forged copies of the victim's roles the attacker does not hold (their own roles are
     * cached by the attacker's authentication before the payload is validated): the stored record
     * with the administrator grant added, so the cache's `read` build would accept it.
     */
    async function forgedRolesOfVictim(): Promise<Array<IValues>> {
        const forged: Array<IValues> = [];
        for (const roleHid of victim.roles.filter((hid) => !attacker.roles.includes(hid))) {
            const plain = JSON.parse(JSON.stringify(await storedValues("roles", roleHid))) as IValues;
            forged.push({ ...plain, title: FORGED_TITLE, permissions: [...(plain.permissions as Array<RolePermission>), ADMIN_GRANT] });
        }
        expect(forged.length).toBeGreaterThan(0);
        return forged;
    }

    /** Fresh caches, as after a restart or an invalidation: nothing of the victim is cached. */
    function clearCaches(): void {
        Resolver.clearCache();
        UserService.getInstance().clearUserCache();
    }

    /** What the victim's next request sees: the roles their user resolves, and a System gate. */
    async function victimState(): Promise<{ administrator: boolean; titles: Array<string>; systemGate: number }> {
        UserService.getInstance().clearUserCache();
        const roles = await (await UserService.getInstance().getUserById(victim.hid)).getRoles();
        return {
            administrator: PermissionService.getInstance().isAdministrator(roles),
            titles: roles.map((role) => String(role.title)),
            systemGate: (await signed(victim.key, "GET", "/api/system/update")).statusCode,
        };
    }

    /** A device session of the victim, stored the way a login stores one. */
    async function createDeviceSession(ownerHid: string): Promise<string> {
        const schema = ContentService.getInstance().getContentSchemaByName(SYSTEM_BUNDLE, "userDevicesLoggedIn");
        const now = new Date();
        const session = await ContentService.getInstance().create(schema.build({
            device: "Phone",
            refreshToken: "digest-of-a-refresh-token",
            expires: new Date(now.getTime() + 60 * 60 * 1000),
            createdBy: ownerHid,
            updatedBy: ownerHid,
            createdAt: now,
            updatedAt: now,
        }));
        return session._hid.toString();
    }

    let untouched: { administrator: boolean; titles: Array<string>; systemGate: number };

    useSameRealmStructuredClone();

    beforeAll(async () => {
        test.addConfiguration(shopBundle);
        test.addConfiguration({
            ...ordersEntity,
            fields: {
                ...ordersEntity.fields,
                label: ConfigurationGenerator.fields.fieldString(),
                approver: { ...ConfigurationGenerator.fields.fieldReference({ type: "Content__system__roles" }), name: "approver", optional: true },
                approvers,
                owner: { ...ConfigurationGenerator.fields.fieldReference({ type: "Content__system__users" }), name: "owner", optional: true },
            },
        });
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        app = await buildRestApp();

        const { admin, userRoleHid } = await installViaRest(app);
        victim = await createAccount("vera", [userRoleHid], admin.hid);
        attacker = await createAccount("mallory", [userRoleHid], admin.hid);

        guardedRecords = {
            Content__system__users: victim.hid,
            Content__system__roles: victim.roles[0],
            Content__system__tenants: hidOf((await storedList("tenants"))[0]?._hid),
            Content__system__userApiKeys: apiKeyHid(victim.key),
            Content__system__userDevicesLoggedIn: await createDeviceSession(victim.hid),
        };

        clearCaches();
        untouched = await victimState();
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("the victim starts as a plain user, refused at the System gate", () => {
        expect(untouched.administrator).toBe(false);
        expect(untouched.titles).not.toContain(FORGED_TITLE);
        expect(untouched.systemGate).toBe(403);
    });

    it("a forged role embedded in a create payload does not become the victim's role", async () => {
        const forged = await forgedRolesOfVictim();
        clearCaches();

        const created = await signed(attacker.key, "POST", "/api/content/shop/orders", { label: "Order", approver: forged[0], approvers: forged });

        // The probe reached the reference fields: they stored the embedded objects as their hids.
        expect(created.statusCode).toBe(200);
        expect(String(created.json<IValues>().approver)).toBe(String(forged[0]._hid));
        expect(await victimState()).toEqual(untouched);
    });

    it("a forged role embedded in an update payload does not become the victim's role", async () => {
        const forged = await forgedRolesOfVictim();
        const created = await signed(attacker.key, "POST", "/api/content/shop/orders", { label: "Order" });
        expect(created.statusCode).toBe(200);
        const id = hidHex(getHid(created.json<IValues>()));
        clearCaches();

        const updated = await signed(attacker.key, "PUT", `/api/content/shop/orders/${id}`, { label: "Changed", approver: forged[0], approvers: forged });

        expect(updated.statusCode).toBe(200);
        expect(await victimState()).toEqual(untouched);
    });

    it("a forged role embedded in a list filter does not become the victim's role", async () => {
        const forged = await forgedRolesOfVictim();
        clearCaches();

        const filter = encodeURIComponent(JSON.stringify({ fields: { approver: { $eq: forged[0] }, approvers: { $in: forged } } }));
        // Whether the filter is accepted or refused, it must not reach the cache.
        await signed(attacker.key, "GET", `/api/content/shop/orders?filter=${filter}`);

        expect(await victimState()).toEqual(untouched);
    });

    it("a forged user embedded in a payload does not replace the stored user", async () => {
        const storedUser = await storedValues("users", victim.hid);
        const forgedUser: IValues = { ...JSON.parse(JSON.stringify(storedUser)) as IValues, realName: "Forged", roles: [...victim.roles] };
        clearCaches();

        const created = await signed(attacker.key, "POST", "/api/content/shop/orders", { label: "Order", owner: forgedUser });

        expect(created.statusCode).toBe(200);
        const resolved = await Resolver.resolve("BaseCollection", victim.hid);
        expect(resolved.values.realName).toBe("vera");
    });

    it("server code still primes built instances, while plain values of a role are ignored", async () => {
        const schema = ContentService.getInstance().getContentSchemaByName("system", "roles");
        const now = new Date();
        const builtHid = new HerpId("Content__system__roles").toString();
        const built = schema.build({ _hid: builtHid, title: "Built", type: "custom", permissions: [], createdBy: victim.hid, updatedBy: victim.hid, createdAt: now, updatedAt: now });
        clearCaches();

        // A built instance (ContentGenerator, server-side priming) is cached as is.
        await Resolver.primeCache(builtHid, built);
        expect(await Resolver.resolve("BaseCollection", builtHid)).toBe(built);

        // Plain values for a stored role are ignored: the role comes from the database.
        const [forged] = await forgedRolesOfVictim();
        clearCaches();
        await Resolver.primeCache(String(forged._hid), forged);
        Resolver.primeRaw(String(forged._hid), forged);
        const resolved = await Resolver.resolve("BaseCollection", String(forged._hid));
        expect(resolved.values.title).not.toBe(FORGED_TITLE);
    });

    it.each(GUARDED_TYPES)("plain values of a stored %s record are staged by neither primeRaw nor primeCache", async (type) => {
        const hid = guardedRecords[type];
        const field = FORGED_FIELD[type];
        const entity = parseContentType(type)?.entity ?? "";
        const stored = await storedValues(entity, hid);
        const forged: IValues = { ...JSON.parse(JSON.stringify(stored)) as IValues, [field]: FORGED_MARK };
        // The copy is complete: were the type not guarded, the cache's `read` build would keep it.
        const schema = ContentService.getInstance().getContentSchemaByName("system", entity);
        expect(schema.build(forged, undefined, { validationMode: ValidationMode.read }).values[field]).toBe(FORGED_MARK);
        expect(stored[field]).not.toBe(FORGED_MARK);

        clearCaches();
        Resolver.primeRaw(hid, forged);
        expect((await Resolver.resolve("BaseCollection", hid)).values[field]).toBe(stored[field]);

        clearCaches();
        await Resolver.primeCache(hid, forged);
        expect((await Resolver.resolve("BaseCollection", hid)).values[field]).toBe(stored[field]);
    });
});
