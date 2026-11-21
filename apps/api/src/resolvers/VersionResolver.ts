import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import _ from "lodash";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import VersionService from "../system/versions/VersionService.js";
import type { IVersion } from "../system/versions/VersionService.js";
import User from "../system/user/User.js";
import { viewerOf } from "../system/permissions/guardedEntities.js";
import ContentResolver from "./ContentResolver.js";
import type { IHistoryReader } from "./ContentResolver.js";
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
     * its content type's history (per-result permission filtering). The filter is
     * the generic herp filter (e.g. `{ fields: { parent: { $eq: hid } } }`).
     *
     * The history follows the record as the caller reads it (see
     * ContentResolver.historyReaderFor): the versions of a record they may not
     * read are left out, and a change to a field they may not read on it keeps
     * its path but not its values.
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IVersion>> {
        const roles = await args.user.getRoles();
        const viewer = viewerOf(args.user, roles);
        const versions = await VersionService.getInstance().list(args.filter?.fields ?? {});
        const readers = new Map<string, IHistoryReader | undefined>();
        const data: IVersion[] = [];
        for (const version of versions) {
            const parent = String(version.parent ?? "");
            if (!this.can(roles, parent, "read")) { continue; }
            if (!readers.has(parent)) {
                readers.set(parent, await ContentResolver.getInstance().historyReaderFor({ roles, viewer, parentHid: parent }));
            }
            const history = readers.get(parent);
            if (!history?.visible) { continue; }
            data.push(history.projectVersion(version));
        }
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
        // A snapshot is the record as it was, read as the caller reads the record today (see
        // ContentResolver.historyReaderFor): no snapshot of a record they may not read, and the
        // field mask of their roles, credentials and other users' roles left out.
        const viewer = viewerOf(args.user, roles);
        const history = await ContentResolver.getInstance().historyReaderFor({ roles, viewer, parentHid: args.parentHid });
        if (!history?.visible) {
            return undefined;
        }
        const snapshot = await VersionService.getInstance().reconstruct(args.parentHid, args.versionHid);
        if (!snapshot) {
            return snapshot;
        }
        // Judged as the parent's type even where the stored snapshot carries no `_hid`.
        if (snapshot._hid) {
            return history.projectSnapshot(snapshot);
        }
        return _.omit(history.projectSnapshot({ ...snapshot, _hid: args.parentHid } as IValues), ["_hid"]) as IValues;
    }
}

export default VersionResolver;
