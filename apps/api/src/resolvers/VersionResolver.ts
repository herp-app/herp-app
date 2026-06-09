import type { IValues } from "../system/fields/BaseCollection.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionService from "../system/permissions/PermissionService.js";
import ContentService from "../system/content/ContentService.js";
import VersionService from "../system/versions/VersionService.js";
import type { IVersion } from "../system/versions/VersionService.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";

/**
 * Version permissions form their own hierarchy, mirroring Content:
 *   - Version                       → all versions
 *   - Version__<bundle>             → all versions of a bundle
 *   - Version__<bundle>__<entity>   → versions of one entity only
 * with two actions: `read` (change history) and `reconstruct` (full
 * point-in-time snapshot). PermissionChecker matches a role's schema as a
 * regex against the needed one, so a grant on a parent level covers children.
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
class VersionResolver {
    private static instance: VersionResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        const register = (schema: string, label: string) => {
            permissionService.register(permissionService.createPermission({
                label, type: "allow", schema, actions: [...VERSION_ACTIONS],
            }));
        };

        register(VERSION_ROOT, "Version permissions for all content");
        const bundles = new Set<string>();
        for (const schema of ContentService.getInstance().getContentSchemas()) {
            bundles.add(schema.bundle);
            register(
                `${VERSION_ROOT}__${schema.bundle}__${schema.entity}`,
                `Version permissions for {{t(${schema.entity}}} of bundle {{t(${schema.bundle}}}`,
            );
        }
        for (const bundle of bundles) {
            register(`${VERSION_ROOT}__${bundle}`, `Version permissions for bundle {{t(${bundle}}}`);
        }
    }

    public static getInstance(): VersionResolver {
        if (!VersionResolver.instance) {
            VersionResolver.instance = new VersionResolver();
        }
        return VersionResolver.instance;
    }

    /** The Version permission schema for a content hid, e.g. `Version__his__order`. */
    private _versionSchemaFor(contentHid: string): string {
        return `${VERSION_ROOT}__${contentHid.split(".")[0].replace(/^Content__/, "")}`;
    }

    /** Non-throwing permission check (for per-result filtering). */
    private _can(roles: Role[], schema: string, action: VersionAction): boolean {
        return Boolean(PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: `${schema}:${action}`, type: "allow", schema, actions: [action] }),
            roles,
        ).hasAccess());
    }

    /**
     * Filterable version list. Each record is kept only if the caller may read
     * its content type (per-result permission filtering). The filter is the
     * generic herp filter (e.g. `{ fields: { parent: { $eq: hid } } }`).
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IVersion>> {
        const roles = await args.user.getRoles();
        const versions = await VersionService.getInstance().list((args.filter?.fields ?? {}) as IValues);
        const data = versions.filter((v) => this._can(roles, this._versionSchemaFor(String(v.parent ?? "")), "read"));
        return { data, length: data.length };
    }

    /**
     * Full point-in-time reconstruction — requires Version[…]:reconstruct on
     * the content's type. Without `versionHid` the latest snapshot is returned.
     */
    public async reconstruct(args: { user: User; parentHid: string; versionHid?: string }): Promise<IValues | undefined> {
        const roles = await args.user.getRoles();
        if (!this._can(roles, this._versionSchemaFor(args.parentHid), "reconstruct")) {
            const { default: PermissionError } = await import("../system/permissions/PermissionError.js");
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "reconstruct", type: "allow", schema: this._versionSchemaFor(args.parentHid), actions: ["reconstruct"],
            }));
        }
        return VersionService.getInstance().reconstruct(args.parentHid, args.versionHid);
    }
}

export default VersionResolver;
