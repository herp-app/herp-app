import PermissionService from "../system/permissions/PermissionService.js";
import ContentService from "../system/content/ContentService.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";

/**
 * Base for modules whose permissions mirror the Content hierarchy:
 *   - <ROOT>                       → all content
 *   - <ROOT>__<bundle>             → a bundle's content
 *   - <ROOT>__<bundle>__<entity>   → one entity only
 * PermissionChecker matches a role's schema as a regex against the needed one,
 * so a grant on a parent level covers its children.
 *
 * Subclasses (e.g. CommentResolver, VersionResolver) pass the root + actions;
 * this base registers the hierarchy and single-sources the security-critical
 * bits: deriving the permission schema from a content hid, plus the throwing /
 * non-throwing permission checks. Domain logic (author-only edits, mention
 * fan-out, …) stays in the subclass.
 */
abstract class ModulePermissionResolver<Action extends string> {
    protected constructor(
        private readonly root: string,
        private readonly actions: readonly Action[],
    ) {
        const permissionService = PermissionService.getInstance();
        const register = (schema: string, label: string) =>
            permissionService.register(permissionService.createPermission({
                label, type: "allow", schema, actions: [...this.actions],
            }));

        register(this.root, `${this.root} permissions for all content`);
        const bundles = new Set<string>();
        for (const schema of ContentService.getInstance().getContentSchemas()) {
            bundles.add(schema.bundle);
            register(
                `${this.root}__${schema.bundle}__${schema.entity}`,
                `${this.root} permissions for {{t(${schema.entity}}} of bundle {{t(${schema.bundle}}}`,
            );
        }
        for (const bundle of bundles) {
            register(`${this.root}__${bundle}`, `${this.root} permissions for bundle {{t(${bundle}}}`);
        }
    }

    /** The permission schema for a content hid, e.g. `Version__his__order`. */
    protected schemaFor(contentHid: string): string {
        return `${this.root}__${contentHid.split(".")[0].replace(/^Content__/, "")}`;
    }

    /** Non-throwing check: may these roles perform `action` on the content's
     *  type? Used for per-result list filtering. */
    protected can(roles: Role[], contentHid: string, action: Action): boolean {
        const schema = this.schemaFor(contentHid);
        return Boolean(PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: `${schema}:${action}`, type: "allow", schema, actions: [action] }),
            roles,
        ).hasAccess());
    }

    /** Throwing check: gates `action` on the content's type, throws PermissionError. */
    protected async check(user: User, contentHid: string, action: Action): Promise<void> {
        const roles = await user.getRoles();
        const schema = this.schemaFor(contentHid);
        PermissionService.getInstance().checkPermission(
            PermissionService.getInstance().createPermission({
                label: `Permission to ${action} ${this.root} of ${contentHid}`,
                type: "allow", schema, actions: [action],
            }),
            roles,
        );
    }
}

export default ModulePermissionResolver;
