import type { IPermission } from "../system/permissions/Permission.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionService from "../system/permissions/PermissionService.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import User from "../system/user/User.js";

/**
 * Exposes the permissions the running system has registered (every resolver
 * registers what it checks against at boot), so a role editor can offer them
 * as a matrix instead of free-typed schema names. Reading the catalogue is
 * gated on reading roles: whoever may see roles may see what they can hold.
 */
class PermissionResolver {
    private static instance: PermissionResolver;

    private readonly permissionReadRoles = PermissionService.getInstance().createPermission({
        label: "Read the registered permissions",
        type: "allow",
        schema: "Content__system__roles",
        actions: ["read"],
    });

    private constructor() {}

    public static getInstance(): PermissionResolver {
        if (!PermissionResolver.instance) {
            PermissionResolver.instance = new PermissionResolver();
        }
        return PermissionResolver.instance;
    }

    /** All registered permissions, sorted by schema then field chain. */
    public async getRegisteredPermissions(user: User): Promise<IListResponse<IPermission>> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(this.permissionReadRoles, roles, subjectOf(user));

        const data = PermissionService.getInstance().getPermissions()
            .map((permission): IPermission => ({
                label: permission.label,
                type: permission.values.type,
                schema: permission.schemaName,
                fields: permission.fields,
                actions: permission.actions,
            }))
            .sort((a, b) => a.schema.localeCompare(b.schema)
                || (a.fields ?? []).join(".").localeCompare((b.fields ?? []).join(".")));

        return { data, length: data.length };
    }
}

export default PermissionResolver;
