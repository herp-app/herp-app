import type { IValues } from "../fields/BaseCollection.js";
import { parseContentType } from "herp-types";
import type { IGuardViewer } from "./guardedEntities.js";
import type { IPermission } from "./Permission.js";
import type Role from "../user/Role.js";
import type User from "../user/User.js";
import { ACTING_APP_ACTIONS } from "herp-types/utils";
import TestSetup from "../../../test/TestSetup.js";
import SchemaService from "../schemas/SchemaService.js";
import userDevicesLoggedInSystemConfiguration from "../user/UserDevicesLoggedInSystemConfigurations.js";
import {
    assertPrivilegedCreate,
    assertWrite,
    hiddenFieldsByHid,
    mayWrite,
    nestedHiddenFieldNames,
    ownerWritablePayload,
    presentablePaths,
    projectOutbound,
    readOnlyFields,
    ruleFor,
    viewerOf,
} from "./guardedEntities.js";
import ValidationError from "../schemas/ValidationError.js";
import { DEFAULT_USER_ROLE_HID } from "herp-types";
import PermissionError from "./PermissionError.js";
import { redactHistoryChanges } from "./guardedHistory.js";
import { GUARDED_OWNER_FIELDS, GUARDED_TYPES, ownerFieldOf } from "./guardedTypes.js";
import { sensitiveValuePaths, stripSensitive } from "../utils/sensitiveValues.js";

/**
 * @file Tests of the guarded system entities (guardedEntities.ts). They cover what a viewer receives
 * of a guarded row, the read-only fields (the profile fields a user writes on their own record, the
 * time zone among them), identity grants and the owners of guarded records, and a
 * viewer an app acting as the user is, for whom every guarded write is refused. A populated record
 * nested deeper than the projection walks is left out, never passed on unprojected. A value nested
 * deeper with no record in it is kept whole and unwalked, also a list of 130,000 items down there,
 * which the check for a record used to spread onto the stack. For an administrator that list is
 * checked through the credential walk, since projectOutbound leaves an administrator's read as it is.
 * And the default user role, the role every instance has under one hid: nobody deletes it.
 */

const ALICE = "Content__system__users.6ace02129dfd2ab0d4abfe30";
const BOB = "Content__system__users.6ace0212819074c0b71ffdf7";
const ROLE = "Content__system__roles.6ace0212f91ae307b315a583";
const VARIANT = "Content__his__variant.6ace0212eb0c22d277a99950";
const APP = "App.aa0000000000000000000001";
const ORDER = "Content__his__order.6ace02123af550b0a7846545";

const alice: IGuardViewer = { userHid: ALICE, isAdmin: false, canManageIdentity: false };
const admin: IGuardViewer = { userHid: "Content__system__users.6ace02130754e3d9010463fc", isAdmin: true, canManageIdentity: true };

/**
 * The outbound shapes of guarded system rows (guardedEntities.ts) that need no store: what a
 * viewer receives of a nested row, of a row's history and of a search's presentation paths.
 */
describe("guardedEntities: outbound shapes", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("judges a field by the type of its document: a `roles` field elsewhere stays", () => {
        const variant = { _hid: VARIANT, roles: ["buyer"], label: "v" } as unknown as IValues;
        expect(projectOutbound(variant, alice)).toBe(variant);

        const order = {
            _hid: ORDER,
            roles: ["seller"],
            manager: { _hid: BOB, realName: "bob", roles: [ROLE] },
            author: { _hid: ALICE, realName: "alice", roles: [ROLE] },
        } as unknown as IValues;
        const shaped = projectOutbound(order, alice) as Record<string, Record<string, unknown>>;
        expect(shaped.roles).toEqual(["seller"]);
        expect(shaped.manager).toEqual({ _hid: BOB, realName: "bob" });
        expect(shaped.author.roles).toEqual([ROLE]);
        expect(order.manager).toEqual({ _hid: BOB, realName: "bob", roles: [ROLE] });
        expect(projectOutbound(order, admin)).toBe(order);
    });

    it("leaves out a populated record nested deeper than the projection walks, in a document and in a list", () => {
        /** `leaf` placed `depth` steps below the top, each step a document's `parent`. */
        const nested = (depth: number, leaf: IValues): IValues => {
            let value = leaf;
            for (let index = 0; index < depth; index++) {
                value = { _hid: ORDER, title: `o${index}`, parent: value } as unknown as IValues;
            }
            return value;
        };
        const bob = { _hid: BOB, realName: "bob", roles: [ROLE] } as unknown as IValues;

        for (const depth of [33, 40]) {
            const shaped = JSON.stringify(projectOutbound(nested(depth, bob), alice));
            expect([depth, shaped.includes(ROLE), shaped.includes(BOB)]).toEqual([depth, false, false]);
        }
        // A list whose items sit below the depth goes as a whole: an item alone cannot leave a hole.
        const inList = projectOutbound(nested(31, { _hid: ORDER, title: "list", items: [bob] } as unknown as IValues), alice);
        expect(JSON.stringify(inList)).not.toContain(ROLE);
        expect(JSON.stringify(inList)).toContain("\"title\":\"list\"");
        // Within the depth, the record stays and loses only what the viewer may not read.
        const within = JSON.stringify(projectOutbound(nested(32, bob), alice));
        expect([within.includes(BOB), within.includes(ROLE)]).toEqual([true, false]);
    });

    it("keeps a value nested deeper than the projection walks, whole and unwalked, when no record is in it", () => {
        /** A JSON value nesting `levels` documents, the leaf `leaf`. */
        const nested = (levels: number, leaf: unknown = "leaf"): unknown => levels === 0 ? leaf : { next: nested(levels - 1, leaf) };
        const order = { _hid: ORDER, title: "order", data: { payload: nested(40), rows: [nested(38), "plain"] } } as unknown as IValues;

        expect(projectOutbound(order, alice)).toBe(order);

        // A populated user below the depth in the same value still goes, and only that part.
        const bob = { _hid: BOB, realName: "bob", roles: [ROLE] };
        const withBob = { ...order, deep: nested(35, bob) } as unknown as IValues;
        const shaped = projectOutbound(withBob, alice);
        expect(JSON.stringify(shaped)).not.toContain(BOB);
        expect(shaped.data).toBe(order.data);
    });

    it("keeps a list of 130,000 numbers nested 34 deep, without a stack overflow", () => {
        /** A JSON value nesting `levels` documents, the leaf `leaf`. */
        const nested = (levels: number, leaf: unknown): unknown => levels === 0 ? leaf : { next: nested(levels - 1, leaf) };
        const list = Array.from({ length: 130_000 }, (_, index) => index % 10);
        const order = { _hid: ORDER, title: "order", data: { blob: nested(34, list) } } as unknown as IValues;

        expect(projectOutbound(order, alice)).toBe(order);
        // An administrator's read is not projected at all (projectOutbound returns at once). The walk an
        // administrator's read does go through is the credential walk of the read mask.
        expect(sensitiveValuePaths(undefined, order)).toEqual([]);
        expect(stripSensitive(undefined, order)).toBe(order);
    });

    it("hides the history of a hidden field: path kept, values gone", () => {
        expect(hiddenFieldsByHid(BOB, alice)).toEqual(["roles"]);
        expect(hiddenFieldsByHid(ALICE, alice)).toEqual([]);
        expect(hiddenFieldsByHid(ROLE, alice)).toEqual(["permissions"]);
        expect(hiddenFieldsByHid(ROLE, admin)).toEqual([]);
        expect(hiddenFieldsByHid(VARIANT, alice)).toEqual([]);

        const changes = JSON.stringify([
            { path: "roles", before: [ROLE], after: [] },
            { path: "roles.0", after: ROLE },
            { path: "rolesNote", before: "a", after: "b" },
            { path: "realName", before: "bob", after: "Robert" },
        ]);
        expect(JSON.parse(String(redactHistoryChanges(changes, ["roles"])))).toEqual([
            { path: "roles", redacted: true },
            { path: "roles.0", redacted: true },
            { path: "rolesNote", before: "a", after: "b" },
            { path: "realName", before: "bob", after: "Robert" },
        ]);
        expect(redactHistoryChanges(changes, [])).toBe(changes);
        expect(redactHistoryChanges("not json", ["roles"])).toBe("not json");
    });

    it("keeps search presentation paths off credentials and, for the unprivileged, off nested roles", () => {
        const schemaOf = (type: string) => SchemaService.getInstance().getSchemaGeneric(type);
        const forAlice = nestedHiddenFieldNames(alice, schemaOf);
        expect([...forAlice].sort()).toEqual(["password", "permissions", "refreshToken", "roles", "secret"]);
        const forAdmin = nestedHiddenFieldNames(admin, schemaOf);
        expect([...forAdmin].sort()).toEqual(["password", "refreshToken", "secret"]);

        const asked = ["title", "password", "roles", "roles.0", "author.password", "author.roles", "author.realName"];
        expect(presentablePaths(asked, ["password", "roles"], forAlice)).toEqual(["title", "author.realName"]);
        expect(presentablePaths(asked, ["password"], forAdmin)).toEqual(["title", "roles", "roles.0", "author.roles", "author.realName"]);
        expect(presentablePaths(undefined, [], forAlice)).toBeUndefined();
    });
});

/**
 * The write side of the same rules as a form sees it: which fields of a stored row stay
 * read-only for a viewer, and who manages identity at all.
 */
describe("guardedEntities: read-only fields and identity grants", () => {

    const USER_FIELDS = ["_hid", "realName", "password", "language", "timezone", "avatar", "email", "username", "roles", "userType"];
    const identityManager: IGuardViewer = { userHid: BOB, isAdmin: false, canManageIdentity: true };

    it("lets a user who is not privileged set the time zone of their own record, so a profile save keeps it", () => {
        const users = ruleFor("system", "users");
        const payload = { _hid: ALICE, timezone: "America/New_York", roles: [ROLE] };

        expect(readOnlyFields(users, alice, { _hid: ALICE }, ["_hid", "timezone"])).toEqual([]);
        expect(ownerWritablePayload(users, alice, payload)).toEqual({ _hid: ALICE, timezone: "America/New_York" });
        // Clearing it is a change too: empty means the zone of the tenant.
        expect(ownerWritablePayload(users, alice, { _hid: ALICE, timezone: null })).toEqual({ _hid: ALICE, timezone: null });
        // Another user's zone stays read-only.
        expect(readOnlyFields(users, alice, { _hid: BOB }, ["_hid", "timezone"])).toEqual(["timezone"]);
    });

    it("leaves a user only the profile fields of their own record, nothing of another's, and the privileged everything", () => {
        const users = ruleFor("system", "users");
        expect(readOnlyFields(users, alice, { _hid: ALICE }, USER_FIELDS)).toEqual(["email", "username", "roles", "userType"]);
        expect(readOnlyFields(users, alice, { _hid: BOB }, USER_FIELDS)).toEqual(USER_FIELDS.slice(1));
        expect(readOnlyFields(users, admin, { _hid: ALICE }, USER_FIELDS)).toEqual([]);
        expect(readOnlyFields(users, identityManager, { _hid: ALICE }, USER_FIELDS)).toEqual([]);
        // Roles are the privileged's alone; unguarded types are not judged here.
        expect(readOnlyFields(ruleFor("system", "roles"), alice, { _hid: ROLE }, ["title", "permissions"])).toEqual(["title", "permissions"]);
        expect(readOnlyFields(undefined, alice, { _hid: ORDER }, ["number"])).toEqual([]);
        // Device sessions are written by the system only, for administrators too.
        expect(readOnlyFields(ruleFor("system", "userDevicesLoggedIn"), admin, { _hid: "x", createdBy: ALICE }, ["device"])).toEqual(["device"]);
    });

    it("keeps an api key's cloud access with the privileged: refused on an owner's create, dropped from an owner's update, read-only in the form", () => {
        const keys = ruleFor("system", "userApiKeys");
        const KEY_FIELDS = ["_hid", "label", "secret", "cloudAccess"];
        const own = { _hid: "Content__system__userApiKeys.6ace02123af550b0a7846546", createdBy: ALICE };

        expect(readOnlyFields(keys, alice, own, KEY_FIELDS)).toEqual(["secret", "cloudAccess"]);
        expect(readOnlyFields(keys, admin, own, KEY_FIELDS)).toEqual([]);

        expect(() => assertPrivilegedCreate(keys, alice, { label: "mine", cloudAccess: true })).toThrow(ValidationError);
        // An unset value is what a form sends by default; it is dropped, so the default applies.
        expect(assertPrivilegedCreate(keys, alice, { label: "mine", cloudAccess: false })).toEqual({ label: "mine" });
        expect(assertPrivilegedCreate(keys, alice, { label: "mine" })).toEqual({ label: "mine" });
        expect(assertPrivilegedCreate(keys, admin, { label: "for bob", cloudAccess: true })).toEqual({ label: "for bob", cloudAccess: true });
        // Types without privileged fields are left as they are.
        expect(assertPrivilegedCreate(ruleFor("system", "users"), alice, { cloudAccess: true })).toEqual({ cloudAccess: true });
        expect(assertPrivilegedCreate(undefined, alice, { cloudAccess: true })).toEqual({ cloudAccess: true });

        expect(ownerWritablePayload(keys, alice, { _hid: own._hid, label: "renamed", cloudAccess: true })).toEqual({ _hid: own._hid, label: "renamed" });
        expect(ownerWritablePayload(keys, admin, { _hid: own._hid, label: "renamed", cloudAccess: true })).toEqual({ _hid: own._hid, label: "renamed", cloudAccess: true });
    });

    it("makes an identity manager of an explicit System__identity grant only, unless the same role denies it", () => {
        const user = { _hid: ALICE } as unknown as User;
        const role = (...permissions: Array<Partial<IPermission>>) => ({ permissions } as unknown as Role);
        const manage: Partial<IPermission> = { type: "allow", schema: "System__identity", actions: ["manage"] };

        expect(viewerOf(user, [role(manage)])).toEqual({ userHid: ALICE, isAdmin: false, canManageIdentity: true });
        expect(viewerOf(user, [role({ type: "allow", schema: "System", actions: ["all"] })]).canManageIdentity).toBe(false);
        expect(viewerOf(user, [role({ type: "allow", schema: "System__identity", actions: ["read"] })]).canManageIdentity).toBe(false);
        // A deny narrowed to fields still names the permission, which has none.
        expect(viewerOf(user, [role(manage, { type: "disallow", schema: "System__identity", fields: ["roles"], actions: ["all"] })]).canManageIdentity).toBe(false);
        // A deny in one role does not take back the grant of another.
        expect(viewerOf(user, [role(manage), role({ type: "disallow", schema: "System__identity", actions: ["manage"] })]).canManageIdentity).toBe(true);
        expect(viewerOf(user, [role({ type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] })])).toMatchObject({ isAdmin: true, canManageIdentity: true });
    });
});

describe("guardedEntities: owners", () => {

    it("takes each rule's owner field from the table the permission checker reads for own grants", () => {
        for (const type of GUARDED_TYPES) {
            const ref = parseContentType(type);
            expect([type, ref && ruleFor(ref.bundle, ref.entity)?.ownerField]).toEqual([type, GUARDED_OWNER_FIELDS[type]]);
        }
    });

    it("names the owner of a record: the user record itself, the creator anywhere else in content, none outside", () => {
        expect(ownerFieldOf("Content__system__users")).toBe("_hid");
        expect(ownerFieldOf("Content__system__userApiKeys")).toBe("createdBy");
        expect(ownerFieldOf("Content__system__userDevicesLoggedIn")).toBe("createdBy");
        expect(ownerFieldOf("Content__system__roles")).toBe("createdBy");
        expect(ownerFieldOf("Content__crm__notes")).toBe("createdBy");
        expect(ownerFieldOf("View")).toBeUndefined();
    });
});

describe("guardedEntities: an app acting as the user", () => {

    /** An administrator's role as actingAppRole leaves it: data entries only, no administrator grant, no identity entry. */
    const actingAdminRole = {
        actingApp: APP,
        permissions: Object.entries(ACTING_APP_ACTIONS).map(([schema, actions]) => ({type: "allow", schema, actions: [...actions]})),
    } as unknown as Role;
    const delegatedAdmin: IGuardViewer = {...admin, delegated: true};
    const delegatedAlice: IGuardViewer = {...alice, delegated: true};

    it("is a delegated viewer without privileges", () => {
        expect(viewerOf({_hid: ALICE, actingApp: APP} as unknown as User, [actingAdminRole]))
            .toEqual({userHid: ALICE, isAdmin: false, canManageIdentity: false, delegated: true});
        expect(viewerOf({_hid: ALICE} as unknown as User, [actingAdminRole])).not.toHaveProperty("delegated");
    });

    it("refuses every guarded write, the owner's own and an administrator's included", () => {
        for (const type of GUARDED_TYPES) {
            const [, bundleName, entity] = type.split("__");
            const rule = ruleFor(bundleName, entity);
            for (const viewer of [delegatedAdmin, delegatedAlice]) {
                const ownRow = {_hid: `${type}.6ace02123af550b0a7846547`, ...(rule?.ownerField ? {[rule.ownerField]: viewer.userHid} : {})};
                const verdicts = (["create", "update", "delete"] as const).map((action) => mayWrite(rule, viewer, action, ownRow));
                expect([type, viewer.userHid, verdicts]).toEqual([type, viewer.userHid, [false, false, false]]);
            }
        }
    });

    it("refuses the user's own api key and password through an app, which the user may write themself", () => {
        const keys = ruleFor("system", "userApiKeys");
        const users = ruleFor("system", "users");
        const USER_FIELDS = ["_hid", "realName", "password", "language"];

        expect(mayWrite(keys, alice, "create")).toBe(true);
        expect(mayWrite(keys, delegatedAlice, "create")).toBe(false);
        expect(() => assertWrite(keys, delegatedAlice, "create")).toThrow(PermissionError);
        expect(mayWrite(users, alice, "update", {_hid: ALICE})).toBe(true);
        expect(mayWrite(users, delegatedAlice, "update", {_hid: ALICE})).toBe(false);
        expect(readOnlyFields(users, delegatedAlice, {_hid: ALICE}, USER_FIELDS)).toEqual(USER_FIELDS.slice(1));
        // Unguarded types are not judged here.
        expect(mayWrite(undefined, delegatedAlice, "create")).toBe(true);
    });
});


describe("guardedEntities: the default user role", () => {
    const roles = ruleFor("system", "roles");

    it("is deleted by nobody, an administrator included, and is still changed by the privileged", () => {
        const stored = { _hid: DEFAULT_USER_ROLE_HID, title: "User", type: "system" };
        expect(mayWrite(roles, admin, "delete", stored)).toBe(false);
        expect(() => assertWrite(roles, admin, "delete", stored)).toThrow(PermissionError);
        expect(mayWrite(roles, admin, "update", stored)).toBe(true);
    });

    it("is also the system role titled User of an installation older than the fixed hid", () => {
        expect(mayWrite(roles, admin, "delete", { _hid: ROLE, title: "User", type: "system" })).toBe(false);
    });

    it("leaves every other role deletable by the privileged", () => {
        expect(mayWrite(roles, admin, "delete", { _hid: ROLE, title: "Sales", type: "custom" })).toBe(true);
        expect(mayWrite(roles, admin, "delete", { _hid: ROLE, title: "User", type: "custom" })).toBe(true);
    });
});
