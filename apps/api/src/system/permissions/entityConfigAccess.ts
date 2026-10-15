import type Role from "../user/Role.js";
import type { IPermissionSubject } from "./PermissionChecker.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import PermissionService from "./PermissionService.js";
import { getHid } from "../utils/helper.js";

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
 * Fails OPEN (returns `true`) when the config carries no entity, or the entity /
 * bundle cannot be resolved — the caller's generic config-read permission still
 * applies, so this only ever narrows access, never widens it.
 *
 * `actions` should reflect how the config is used: read surfaces (view/display/
 * entity) pass `["read"]`; a form serves create/edit, so pass
 * `["read", "create", "update"]` — otherwise a legitimate create-only ("submit")
 * form would 403 for a user who may create but not read.
 *
 * `subject` is the user: a role holding only own grants (readOwn, updateOwn)
 * on the entity reads its configs too, as it reads records of it.
 */
export function userHasEntityContentAccess(entityRef: unknown, roles: Array<Role>, actions: string[], subject: IPermissionSubject): boolean {
    const entityHid = getHid(entityRef);
    if (!entityHid) return true;

    const entity = EntityService.getInstance().getEntityById(entityHid);
    if (!entity) return true;

    const bundleName = BundleService.getInstance().getBundleById(entity.bundle.toString())?.name;
    if (!bundleName) return true;

    for (const action of actions) {
        const permission = PermissionService.getInstance().createPermission({
            label: `Content ${action} gate for entity config`,
            type: "allow",
            schema: `Content__${bundleName}__${entity.name}`,
            actions: [action],
        });
        if (PermissionService.getInstance().permission(permission, roles, subject).hasAccess()) {
            return true;
        }
    }
    return false;
}
