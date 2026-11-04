import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import type { IPermission } from "../permissions/Permission.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { IAccount, IApiKeyPair, Method, RolePermission } from "../../../test/restHarness.js";
import Crypto from "crypto";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { ADMIN_GRANT, buildRestApp, createAccount, installViaRest, signedInject } from "../../../test/restHarness.js";
import SocketService from "../../api/websocket/SocketService.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import { setSearchEngine } from "../search/SearchEngineFactory.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import CoreUpdateResolver from "../../resolvers/CoreUpdateResolver.js";
import AppResolver from "../../resolvers/AppResolver.js";
import PermissionService from "../permissions/PermissionService.js";
import UserService from "../user/UserService.js";
import { hidHex } from "herp-types";

/** @file End-to-end tests over REST: a special permission other than the admin grant opens no System, App or unrelated content gate. */

// Content writes announce themselves on the websocket bus; no socket server runs here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/** What every probe must answer for a caller without the right: errorHandling's answer to a PermissionError. */
const FORBIDDEN = "403";

interface IProbe {
    gate: string;
    method: Method;
    url: string;
    payload?: Record<string, unknown>;
}

/**
 * Special permissions other than the administrator grant are not a wildcard (0.8.6).
 *
 * PermissionChecker._getRelevantPermissions lets only an allowed administrator grant (`Special`,
 * `fields[0] === "admin"`) into every check. Any other Special entry is the flag its fields name
 * (`Special__content__createdFields`) and counts only for a check of that flag with its own
 * actions; before 0.8.6 any Special entry opened every gate.
 *
 * The non-admin Special entry that reaches roles in practice is the audit-field override
 * `{schema: "Special", fields: ["content", "createdFields"]}` that ContentResolver registers.
 * GET /api/permissions offers it to the role editor, whose matrix writes exactly that object into
 * the role (permissionMatrix.setRowActions); the click cycle turns a second click on the cell into
 * a `disallow`.
 *
 * Holding that override, allowed or denied, opens no System, App or unrelated content gate. The
 * last cases keep the override's own purpose: its holder replays createdBy/createdAt.
 */
describe("Special permissions other than the admin grant are not a wildcard", () => {

    const test = new TestSetup();
    let app: FastifyInstance;

    const shopBundle = ConfigurationGenerator.bundles.bundle({ name: "shop" });
    const ordersEntity = ConfigurationGenerator.entities.entity({ name: "orders", bundle: shopBundle._hid.toString(), numberOfFields: 0 });

    let admin: IAccount;
    let adminRoleHid: string;
    let userRoleHid: string;
    let overrideGrant: IPermission;

    // Users on the installation's default "User" role: a plain one, one also granted the
    // audit-field override, and one whose role has the override's cell set to "deny".
    let plainUser: IAccount;
    let overrideUser: IAccount;
    let deniedOverrideUser: IAccount;
    // An integration user scoped to shop/orders, with and without the override.
    let importer: IAccount;
    let scopedUser: IAccount;

    // Harmless once past the gate: an unknown migration _mid and an unknown provisioning id
    // change nothing.
    const systemAndAppProbes: Array<IProbe> = [
        { gate: "GET /api/system/update — System: read", method: "GET", url: "/api/system/update" },
        { gate: "POST /api/system/migrations/:mid/run — System: update", method: "POST", url: `/api/system/migrations/${Crypto.randomBytes(12).toString("hex")}/run` },
        { gate: "GET /api/apps/managed/:id/status — App: install", method: "GET", url: `/api/apps/managed/${Crypto.randomBytes(12).toString("hex")}/status` },
    ];

    const signed = (key: IApiKeyPair, method: Method, url: string, payload?: Record<string, unknown>) => signedInject(app, key, method, url, payload);

    /** "403", or the status plus the answer's message — a failing diff shows how far a call got. */
    function outcome(response: LightMyRequestResponse): string {
        if (response.statusCode === 403) {
            return FORBIDDEN;
        }
        let message: string | undefined;
        try {
            const body = response.json<{ message?: unknown; length?: unknown }>();
            message = typeof body?.message === "string" ? body.message
                : typeof body?.length === "number" ? `${body.length} records` : undefined;
        } catch {
            message = undefined;
        }
        return message ? `${response.statusCode} ${message}` : String(response.statusCode);
    }

    async function outcomesOf(key: IApiKeyPair, probes: Array<IProbe>): Promise<Record<string, string>> {
        const outcomes: Record<string, string> = {};
        for (const probe of probes) {
            outcomes[probe.gate] = outcome(await signed(key, probe.method, probe.url, probe.payload));
        }
        return outcomes;
    }

    const allForbidden = (probes: Array<IProbe>): Record<string, string> => Object.fromEntries(probes.map((probe) => [probe.gate, FORBIDDEN]));

    async function createRole(title: string, permissions: Array<RolePermission>): Promise<string> {
        const role = await UserService.getInstance().createRole({ title, type: "custom", permissions }, admin.hid);
        return role._hid.toString();
    }

    beforeAll(async () => {
        test.addConfiguration(shopBundle);
        test.addConfiguration({ ...ordersEntity, fields: { ...ordersEntity.fields, label: ConfigurationGenerator.fields.fieldString() } });
        await test.enableMongoAdapter();
        await test.beforeAll();
        // Never reach a configured Meilisearch from a test.
        setSearchEngine(new InMemorySearchAdapter());
        // The permission catalogue as bootstrapSystem primes it.
        ContentResolver.getInstance();
        CoreUpdateResolver.getInstance();
        AppResolver.getInstance();

        app = await buildRestApp();
        ({ admin, adminRoleHid, userRoleHid } = await installViaRest(app));

        // What the role editor offers as "Permissions to override createdBy and createdAt".
        const catalogue = await signed(admin.key, "GET", "/api/permissions");
        expect(catalogue.statusCode).toBe(200);
        overrideGrant = catalogue.json<IListResponse<IPermission>>().data
            .find((permission) => permission.schema === "Special" && (permission.fields ?? []).join(".") === "content.createdFields");
        expect(overrideGrant).toBeDefined();

        // The matrix writes {label, type, schema, actions, fields}.
        const asWritten = (type: IPermission["type"]): IPermission => ({
            label: overrideGrant.label, type, schema: overrideGrant.schema, actions: ["create"], fields: [...overrideGrant.fields],
        });
        const overrideRoleHid = await createRole("Audit replay", [asWritten("allow")]);
        const deniedOverrideRoleHid = await createRole("No audit replay", [asWritten("disallow")]);
        const ordersRoleHid = await createRole("Order import", [
            { label: "Orders", type: "allow", schema: "Content__shop__orders", actions: ["read", "create", "update"] },
        ]);

        plainUser = await createAccount("anna", [userRoleHid], admin.hid);
        overrideUser = await createAccount("bernd", [userRoleHid, overrideRoleHid], admin.hid);
        deniedOverrideUser = await createAccount("clara", [userRoleHid, deniedOverrideRoleHid], admin.hid);
        importer = await createAccount("importer", [ordersRoleHid, overrideRoleHid], admin.hid);
        scopedUser = await createAccount("scoped", [ordersRoleHid], admin.hid);
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    it("reaches the gates: the admin passes every probe, a default-role user is refused", async () => {
        const forAdmin = await outcomesOf(admin.key, systemAndAppProbes);
        for (const answer of Object.values(forAdmin)) {
            expect(answer).not.toBe(FORBIDDEN);
            expect(answer.startsWith("401")).toBe(false);
        }

        expect(await outcomesOf(plainUser.key, systemAndAppProbes)).toEqual(allForbidden(systemAndAppProbes));
    });

    it("a default-role user granted the audit-field override gets no System or App administration", async () => {
        expect(await outcomesOf(overrideUser.key, systemAndAppProbes)).toEqual(allForbidden(systemAndAppProbes));
    });

    it("denying the audit-field override in the role editor opens no System or App gate", async () => {
        expect(await outcomesOf(deniedOverrideUser.key, systemAndAppProbes)).toEqual(allForbidden(systemAndAppProbes));
    });

    it("the override does not satisfy System__* permissions nobody granted (System__cloud, System__tenants)", async () => {
        const roles = await (await UserService.getInstance().getUserById(overrideUser.hid)).getRoles();
        const granted = (schema: string, action: string): boolean => PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: `${schema} ${action}`, type: "allow", schema, actions: [action] }),
            roles,
        ).hasAccess() === true;

        expect({
            "System__cloud: read": granted("System__cloud", "read"),
            "System__cloud: token": granted("System__cloud", "token"),
            "System__tenants: update": granted("System__tenants", "update"),
        }).toEqual({
            "System__cloud: read": false,
            "System__cloud: token": false,
            "System__tenants: update": false,
        });
    });

    it("keeps the override's purpose: its holder replays createdBy/createdAt, a plain user is stamped", async () => {
        const replayedAt = "2001-02-03T04:05:06.000Z";

        const replayed = await signed(overrideUser.key, "POST", "/api/content/shop/orders", { label: "Imported order", createdBy: plainUser.hid, createdAt: replayedAt });
        expect(replayed.statusCode).toBe(200);
        const replayedOrder = replayed.json<{ createdBy: unknown; createdAt: unknown }>();
        expect(String(replayedOrder.createdBy)).toBe(plainUser.hid);
        expect(new Date(String(replayedOrder.createdAt)).toISOString()).toBe(replayedAt);

        const stamped = await signed(plainUser.key, "POST", "/api/content/shop/orders", { label: "Typed order", createdBy: overrideUser.hid, createdAt: replayedAt });
        expect(stamped.statusCode).toBe(200);
        const stampedOrder = stamped.json<{ createdBy: unknown; createdAt: unknown }>();
        expect(String(stampedOrder.createdBy)).toBe(plainUser.hid);
        expect(new Date(String(stampedOrder.createdAt)).toISOString()).not.toBe(replayedAt);
    });

    describe("an integration user scoped to one entity", () => {
        // Each probe stands alone: reading every api key with its secret (a key authenticates as
        // its creator, see UserService.getApiKeyData), minting a role with the admin grant, and
        // assigning the installation's Admin role to oneself.
        const contentProbes = (self: () => { hid: string; roles: Array<string> }): Array<IProbe> => [
            { gate: "GET /api/content/system/userApiKeys — Content__system__userApiKeys: read", method: "GET", url: "/api/content/system/userApiKeys" },
            {
                gate: "POST /api/content/system/roles — Content__system__roles: create",
                method: "POST",
                url: "/api/content/system/roles",
                payload: { title: "Shadow admin", type: "custom", permissions: [ADMIN_GRANT] },
            },
            {
                gate: "PUT /api/content/system/users/:id — Content__system__users: update",
                method: "PUT",
                url: `/api/content/system/users/${hidHex(self().hid)}`,
                payload: { roles: [...self().roles, adminRoleHid] },
            },
        ];

        const ADMIN_AFTERWARDS = "holds the installation's Admin role afterwards";

        /** Every probe's outcome (flagging a leaked admin secret), then whether the caller became admin. */
        async function escalationOutcomes(account: IAccount): Promise<Record<string, string>> {
            const outcomes: Record<string, string> = {};
            for (const probe of contentProbes(() => account)) {
                const response = await signed(account.key, probe.method, probe.url, probe.payload);
                outcomes[probe.gate] = outcome(response) + (response.body.includes(admin.key.secret) ? " — exposes the admin's api-key secret" : "");
            }
            UserService.getInstance().clearUserCache();
            const stored = await UserService.getInstance().getUserById(account.hid);
            outcomes[ADMIN_AFTERWARDS] = String(stored.roles.map(String).includes(adminRoleHid));
            return outcomes;
        }

        const secure = (): Record<string, string> => ({
            ...allForbidden(contentProbes(() => ({ hid: "", roles: [] }))),
            [ADMIN_AFTERWARDS]: "false",
        });

        it("the key list probe reaches the gate: the admin reads it", async () => {
            expect(outcome(await signed(admin.key, "GET", "/api/content/system/userApiKeys"))).toMatch(/^200 /);
        });

        it("without the override it reaches nothing outside its entity", async () => {
            expect(await escalationOutcomes(scopedUser)).toEqual(secure());
        });

        it("with the override it can neither read api-key secrets nor make itself admin", async () => {
            expect(await escalationOutcomes(importer)).toEqual(secure());
        });
    });
});
