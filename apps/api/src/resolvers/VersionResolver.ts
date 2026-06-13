import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import VersionService from "../system/versions/VersionService.js";
import type { IVersion } from "../system/versions/VersionService.js";
import User from "../system/user/User.js";
import ModulePermissionResolver from "./ModulePermissionResolver.js";

/**
 * Version permissions form their own hierarchy, mirroring Content (see
 * {@link ModulePermissionResolver}), with two actions: `read` (change history)
 * and `reconstruct` (full point-in-time snapshot).
 */
const VERSION_ROOT = "Version";
const VERSION_ACTIONS = ["read", "reconstruct"] as const;
type VersionAction = typeof VERSION_ACTIONS[number];

/**
 * Permission layer for the Versions module. VersionService is permission-less;
 * this resolver gates access through the Version permission hierarchy:
 * `list` returns the generic, filterable list with each record dropped unless
 * the caller may read it (per-result), and `reconstruct` checks the specific
 * content's permission.
 */
class VersionResolver extends ModulePermissionResolver<VersionAction> {
    private static instance: VersionResolver;

    private constructor() {
        super(VERSION_ROOT, VERSION_ACTIONS);
    }

    public static getInstance(): VersionResolver {
        if (!VersionResolver.instance) {
            VersionResolver.instance = new VersionResolver();
        }
        return VersionResolver.instance;
    }

    /**
     * Filterable version list. Each record is kept only if the caller may read
     * its content type (per-result permission filtering). The filter is the
     * generic herp filter (e.g. `{ fields: { parent: { $eq: hid } } }`).
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IVersion>> {
        const roles = await args.user.getRoles();
        const versions = await VersionService.getInstance().list((args.filter?.fields ?? {}) as IValues);
        const data = versions.filter((v) => this.can(roles, String(v.parent ?? ""), "read"));
        return { data, length: data.length };
    }

    /**
     * Full point-in-time reconstruction — requires Version[…]:reconstruct on
     * the content's type. Without `versionHid` the latest snapshot is returned.
     */
    public async reconstruct(args: { user: User; parentHid: string; versionHid?: string }): Promise<IValues | undefined> {
        const roles = await args.user.getRoles();
        if (!this.can(roles, args.parentHid, "reconstruct")) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "reconstruct", type: "allow", schema: this.schemaFor(args.parentHid), actions: ["reconstruct"],
            }));
        }
        return VersionService.getInstance().reconstruct(args.parentHid, args.versionHid);
    }
}

export default VersionResolver;
