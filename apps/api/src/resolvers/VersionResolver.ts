import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import _ from "lodash";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import VersionService from "../system/versions/VersionService.js";
import type { IVersion } from "../system/versions/VersionService.js";
import User from "../system/user/User.js";
import { projectOutbound, viewerOf } from "../system/permissions/guardedEntities.js";
import { canSeeRowByHid, projectVersionFor, visibleRowHids } from "../system/permissions/guardedHistory.js";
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
     *
     * The history of a guarded system row follows the row (see guardedEntities):
     * the versions of another user's api key or device session are left out for
     * a viewer who is not privileged, and a change to a field the viewer may not
     * read on the row (another user's roles, the permissions of a role) keeps
     * its path but not its values.
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IVersion>> {
        const roles = await args.user.getRoles();
        const viewer = viewerOf(args.user, roles);
        const versions = await VersionService.getInstance().list(args.filter?.fields ?? {});
        const readable = versions.filter((v) => this.can(roles, String(v.parent ?? ""), "read"));
        const visible = await visibleRowHids(readable.map((v) => String(v.parent ?? "")), viewer);
        const data = readable
            .filter((v) => visible.has(String(v.parent ?? "")))
            .map((v) => projectVersionFor(v, viewer));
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
        // A snapshot is the row as it was. The guarded fields are projected as on a read of the
        // row today (other users' roles, the permissions of roles); the field denies of the Content
        // permissions do not apply: the Version permissions decide, as for the change list.
        const viewer = viewerOf(args.user, roles);
        if (!(await canSeeRowByHid(args.parentHid, viewer))) {
            return undefined;
        }
        const snapshot = await VersionService.getInstance().reconstruct(args.parentHid, args.versionHid);
        if (!snapshot) {
            return snapshot;
        }
        // Judged as the parent's type even where the stored snapshot carries no `_hid`.
        if (snapshot._hid) {
            return projectOutbound(snapshot, viewer);
        }
        return _.omit(projectOutbound({ ...snapshot, _hid: args.parentHid } as IValues, viewer), ["_hid"]) as IValues;
    }
}

export default VersionResolver;
