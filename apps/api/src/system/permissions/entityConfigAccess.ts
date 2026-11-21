import type Role from "../user/Role.js";
import type { IPermissionSubject } from "./PermissionChecker.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import PermissionService from "./PermissionService.js";
import { hidOf } from "../utils/helper.js";
import { contentTypeOf } from "herp-types";

/**
 * @file The gate coupling a config read (form / view / display / entity / timeline) to the content
 * permission on the entity the config is built on.
 */

/**
 * The content rights any of which lets a user read an entity's STRUCTURE: its entity
 * config, a form on it, a timeline config targeting it. A form serves create and
 * edit, so a create-only ("submit") or update-only role needs the field structure as
 * much as a reader; records themselves stay behind read.
 */
export const ENTITY_STRUCTURE_ACTIONS: ReadonlyArray<string> = ["read", "create", "update"];

/**
 * Whether the user has any of `actions` on the CONTENT of the entity a config
 * (form / view / display / entity) is built on.
 *
 * Config-read endpoints are otherwise gated only on a generic per-config-type
 * grant (`Form:read`, `View:read`, …), decoupled from the entity behind them —
 * so a user holding that broad grant could read the field structure of, say, the
 * tenant create-form without any right to tenants. This couples the config read
 * back to the underlying entity: a user with NO relevant content permission on
 * the entity may not read its config structure.
 *
 * Fails OPEN (returns `true`) when the config carries no entity (undefined, null
 * or `""`), or the entity / bundle cannot be resolved — the caller's generic
 * config-read permission still applies, so this only ever narrows access, never
 * widens it. The reference may come in any shape (hid string, HerpId, populated
 * record or BaseCollection, also one whose `_hid` is a HerpId): a HerpId once read
 * as "no entity" and opened the gate for every entity config. Any other value that
 * yields no hid (a String object, an array, a record without `_hid`) is a reference
 * the gate cannot read, and it fails CLOSED.
 *
 * `actions` should reflect how the config is used: reading an entity's STRUCTURE
 * (the entity config, a form, a timeline config) passes `ENTITY_STRUCTURE_ACTIONS`
 * — otherwise a legitimate create-only ("submit") form would 403 for a user who
 * may create but not read; surfaces that show records (views, displays, a
 * timeline feed) pass `["read"]`.
 *
 * `subject` is the user: a role holding only own grants (readOwn, updateOwn)
 * on the entity reads its configs too, as it reads records of it.
 */
export function userHasEntityContentAccess(entityRef: unknown, roles: Array<Role>, actions: ReadonlyArray<string>, subject: IPermissionSubject): boolean {
    const entityHid = hidOf(entityRef);
    if (!entityHid) { return entityRef === undefined || entityRef === null || entityRef === ""; }

    const entity = EntityService.getInstance().getEntityById(entityHid);
    if (!entity) { return true; }

    const bundleName = BundleService.getInstance().getBundleById(entity.bundle.toString())?.name;
    if (!bundleName) { return true; }

    for (const action of actions) {
        const permission = PermissionService.getInstance().createPermission({
            label: `Content ${action} gate for entity config`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity.name),
            actions: [action],
        });
        if (PermissionService.getInstance().permission(permission, roles, subject).hasAccess()) {
            return true;
        }
    }
    return false;
}
