import type { IValues } from "../system/fields/BaseCollection.js";
import PermissionService from "../system/permissions/PermissionService.js";
import ContentService from "../system/content/ContentService.js";
import VersionService from "../system/versions/VersionService.js";
import type { IVersion } from "../system/versions/VersionService.js";
import User from "../system/user/User.js";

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
 * Permission layer for the Versions module. VersionService aggregates
 * (permission-less); this resolver gates access through the Version permission
 * hierarchy — registering the global / per-bundle / per-entity permissions so
 * they're grantable at any level in the role UI, and checking per call.
 */
class VersionResolver {
    private static instance: VersionResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        const register = (schema: string, label: string) => {
            permissionService.register(permissionService.createPermission({
                label,
                type: "allow",
                schema,
                actions: [...VERSION_ACTIONS],
            }));
        };

        // Global level.
        register(VERSION_ROOT, "Version permissions for all content");

        // Per-bundle and per-entity levels (mirrors ContentResolver's per-entity
        // registration; bundles deduped).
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

    /**
     * The needed permission schema for a content document, e.g.
     * `Version__his__order` for `Content__his__order.123`.
     */
    private _versionSchemaFor(parentHid: string): string {
        const contentType = parentHid.split(".")[0].replace(/^Content__/, "");
        return `${VERSION_ROOT}__${contentType}`;
    }

    private async _check(user: User, parentHid: string, action: VersionAction): Promise<void> {
        const roles = await user.getRoles();
        const permission = PermissionService.getInstance().createPermission({
            label: `Permission to ${action} versions of ${parentHid}`,
            type: "allow",
            schema: this._versionSchemaFor(parentHid),
            actions: [action],
        });
        // Throws PermissionError when the user's roles don't grant it.
        PermissionService.getInstance().checkPermission(permission, roles);
    }

    /** Change history for a content document — requires Version[…]:read. */
    public async getHistory(args: { user: User; parentHid: string }): Promise<IVersion[]> {
        await this._check(args.user, args.parentHid, "read");
        return VersionService.getInstance().getHistory(args.parentHid);
    }

    /**
     * Full point-in-time reconstruction — requires Version[…]:reconstruct.
     * Without `versionHid` the latest snapshot is returned.
     */
    public async reconstruct(args: { user: User; parentHid: string; versionHid?: string }): Promise<IValues | undefined> {
        await this._check(args.user, args.parentHid, "reconstruct");
        return VersionService.getInstance().reconstruct(args.parentHid, args.versionHid);
    }
}

export default VersionResolver;
