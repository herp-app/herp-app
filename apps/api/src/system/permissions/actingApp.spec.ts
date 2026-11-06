import type { IPermission } from "./Permission.js";
import { ACTING_APP_ACTIONS, isAdministratorGrant } from "herp-types/utils";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import { actingAppMayCheck, actingAppRole } from "./actingApp.js";
import { GUARDED_TYPES } from "./guardedTypes.js";
import PermissionService from "./PermissionService.js";

/**
 * @file Specs of what an app acting as a user keeps (actingApp.ts): the checks a marked role may
 * count for — the user's data and the configuration reads, with system content read-only except
 * the asset records — and the acting-app copy of a role, whose Admin disallows still narrow it.
 */

const APP = "App.aa0000000000000000000001";

/** The verdict of actingAppMayCheck per action, for one schema. */
function verdicts(schema: string, actions: ReadonlyArray<string>): Record<string, boolean> {
    return Object.fromEntries(actions.map((action) => [action, actingAppMayCheck(schema, [action])]));
}

describe("actingApp", () => {

    const test = new TestSetup();
    const entry = (schema: string, actions: Array<string>, params?: Partial<IPermission>) => ContentGenerator.users.permission(schema, actions, params);

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    describe("actingAppMayCheck", () => {

        it("only reads the guarded system rows: users, roles, tenants, api keys and device sessions", () => {
            const actions = ["read", "readOwn", "create", "update", "updateOwn", "delete", "deleteOwn", "bulkOperations"];
            for (const type of GUARDED_TYPES) {
                expect([type, verdicts(type, actions)]).toEqual([type, {
                    read: true, readOwn: true,
                    create: false, update: false, updateOwn: false, delete: false, deleteOwn: false, bulkOperations: false,
                }]);
            }
        });

        it("keeps every other system content read-only too, the asset records aside", () => {
            expect(verdicts("Content__system__vocabularies", ["read", "create", "update", "delete"])).toEqual({read: true, create: false, update: false, delete: false});
            expect(verdicts("Content__system__versions", ["read", "readOwn", "delete"])).toEqual({read: true, readOwn: true, delete: false});
            // Tasks, comments and notifications are written by their services; their own roots stay open.
            expect(verdicts("Content__system__workflowTasks", ["read", "update"])).toEqual({read: true, update: false});
            expect(verdicts("Content__system__comments", ["create", "updateOwn"])).toEqual({create: false, updateOwn: false});
            expect(verdicts("Content__system__notifications", ["update", "bulkOperations"])).toEqual({update: false, bulkOperations: false});
            expect(verdicts("Content__system", ["read", "create"])).toEqual({read: true, create: false});
            expect(actingAppMayCheck("Content__system__vocabularies", ["read", "update"])).toBe(false);
            // AssetResolver writes the records of the user's files as the user.
            expect(verdicts("Content__system__assets", ["read", "create", "update", "delete"])).toEqual({read: true, create: true, update: true, delete: true});
        });

        it("lets the user's data and the data modules through, own actions as their base action", () => {
            expect(verdicts("Content__his__order", ["read", "create", "update", "delete", "bulkOperations", "readOwn", "updateOwn", "deleteOwn"]))
                .toEqual({read: true, create: true, update: true, delete: true, bulkOperations: true, readOwn: true, updateOwn: true, deleteOwn: true});
            expect(actingAppMayCheck("Content__his__order", ["update", "bulkOperations"])).toBe(true);
            // A bundle that merely begins with the same letters is no system content.
            expect(actingAppMayCheck("Content__systemic__notes", ["create"])).toBe(true);
            expect(verdicts("WorkflowTask", ["read", "update"])).toEqual({read: true, update: true});
            expect(verdicts("Comment", ["create", "delete"])).toEqual({create: true, delete: true});
            expect(actingAppMayCheck("Asset", ["delete"])).toBe(true);
            expect(actingAppMayCheck("Workflow__his__invoice__key", ["execute"])).toBe(true);
        });

        it("refuses administration, the Special flags and a check naming no action", () => {
            expect(verdicts("App", ["read", "install", "task"])).toEqual({read: false, install: false, task: false});
            expect(verdicts("System", ["read", "update"])).toEqual({read: false, update: false});
            expect(actingAppMayCheck("Form", ["update"])).toBe(false);
            expect(actingAppMayCheck("Vocabulary", ["manage"])).toBe(false);
            expect(actingAppMayCheck("Special__content__createdFields", ["create"])).toBe(false);
            expect(actingAppMayCheck("Content__his__order", ["all"])).toBe(false);
            expect(actingAppMayCheck("Content__his__order", [])).toBe(false);
        });
    });

    describe("actingAppRole", () => {

        it("turns the administrator grant into allow entries on exactly the roots an acting app may use", () => {
            const admin = test.createRole(ContentGenerator.users.role([entry("Special", ["all"], {fields: ["admin"]})]));

            const acting = actingAppRole(admin, APP);

            expect(acting.permissions.map((p) => p.schema)).toEqual(Object.keys(ACTING_APP_ACTIONS));
            for (const p of acting.permissions) {
                expect([p.schema, p.type, p.fields, p.actions]).toEqual([p.schema, "allow", undefined, ["all"]]);
            }
            expect(acting.permissions.some(isAdministratorGrant)).toBe(false);
        });

        it("lets a disallow of the Admin role narrow the app, and the cap the converted `all`", () => {
            const admin = test.createRole(ContentGenerator.users.role([
                entry("Special", ["all"], {fields: ["admin"]}),
                entry("Content__finance", ["all"], {type: "disallow"}),
            ]));
            const roles = [actingAppRole(admin, APP)];
            const may = (schema: string, action: string) => PermissionService.getInstance()
                .permission(PermissionService.getInstance().createPermission({label: "probe", type: "allow", schema, actions: [action]}), roles)
                .hasAccess() === true;

            expect(may("Content__finance__invoice", "read")).toBe(false);
            expect(may("Content__crm__notes", "read")).toBe(true);
            expect(may("Content__crm__notes", "delete")).toBe(true);
            expect(may("Workflow", "update")).toBe(false);
            expect(may("Content__system__users", "update")).toBe(false);
            expect(may("Content__system__assets", "update")).toBe(true);
        });

        it("drops the entries only administration needs and keeps the data entries, disallows and own grants included", () => {
            const kept = [
                entry("Content__finance", ["all"], {type: "disallow"}),
                entry("Content__his.*", ["all"]),
                entry("Content__crm__notes", ["readOwn"]),
            ];
            const dropped = [
                entry("System__identity", ["manage"]),
                entry("System__cloud", ["manage"]),
                entry("System", ["all"]),
                entry("App", ["all"]),
                entry("Special", ["create"], {fields: ["content.createdFields"]}),
                entry("Special__content__createdFields", ["create"]),
                entry("Special", ["all"], {type: "disallow", fields: ["admin"]}),
            ];
            const role = test.createRole(ContentGenerator.users.role([dropped[0], kept[0], ...dropped.slice(1, 4), kept[1], ...dropped.slice(4), kept[2]]));

            expect(actingAppRole(role, APP).permissions).toEqual(kept);
        });

        it("keeps the role's hid, title and type, marks the copy with the app and leaves the input role unchanged", () => {
            const admin = test.createRole(ContentGenerator.users.role([entry("Special", ["all"], {fields: ["admin"]}), entry("Content__finance", ["all"], {type: "disallow"})]));
            const permissions = admin.permissions;

            const acting = actingAppRole(admin, APP);

            expect(acting).not.toBe(admin);
            expect(acting._hid.toString()).toBe(admin._hid.toString());
            expect([acting.title, acting.type]).toEqual([admin.title, admin.type]);
            expect(acting.actingApp).toBe(APP);
            expect(acting.permissions).toHaveLength(Object.keys(ACTING_APP_ACTIONS).length + 1);
            expect(admin.actingApp).toBeUndefined();
            expect(admin.permissions).toBe(permissions);
            expect(admin.permissions).toHaveLength(2);
            expect(admin.permissions.some(isAdministratorGrant)).toBe(true);
            expect(admin.values.permissions).toBe(permissions);
        });
    });
});
