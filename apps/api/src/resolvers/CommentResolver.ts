import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ContentService from "../system/content/ContentService.js";
import CommentService from "../system/comments/CommentService.js";
import type { IComment } from "../system/comments/CommentService.js";
import MentionNotificationService from "../system/notifications/MentionNotificationService.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";

/**
 * Comment permissions form their own hierarchy, mirroring Content / Version:
 *   - Comment                       → all comments
 *   - Comment__<bundle>             → comments on a bundle's content
 *   - Comment__<bundle>__<entity>   → comments on one entity only
 * with create / read / update / delete actions. On top of the permission,
 * edit and delete are restricted to the comment's original author.
 */
const COMMENT_ROOT = "Comment";
const COMMENT_ACTIONS = ["create", "read", "update", "delete"] as const;
type CommentAction = typeof COMMENT_ACTIONS[number];

/**
 * Permission layer for the Comment module. CommentService persists
 * (permission-less); this resolver gates access via the Comment hierarchy and
 * enforces author-only edit/delete.
 */
class CommentResolver {
    private static instance: CommentResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        const register = (schema: string, label: string) => {
            permissionService.register(permissionService.createPermission({
                label, type: "allow", schema, actions: [...COMMENT_ACTIONS],
            }));
        };

        register(COMMENT_ROOT, "Comment permissions for all content");
        const bundles = new Set<string>();
        for (const schema of ContentService.getInstance().getContentSchemas()) {
            bundles.add(schema.bundle);
            register(
                `${COMMENT_ROOT}__${schema.bundle}__${schema.entity}`,
                `Comment permissions for {{t(${schema.entity}}} of bundle {{t(${schema.bundle}}}`,
            );
        }
        for (const bundle of bundles) {
            register(`${COMMENT_ROOT}__${bundle}`, `Comment permissions for bundle {{t(${bundle}}}`);
        }
    }

    public static getInstance(): CommentResolver {
        if (!CommentResolver.instance) {
            CommentResolver.instance = new CommentResolver();
        }
        return CommentResolver.instance;
    }

    /** The Comment permission schema for a content document, e.g. `Comment__his__order`. */
    private _commentSchemaFor(parentHid: string): string {
        return `${COMMENT_ROOT}__${parentHid.split(".")[0].replace(/^Content__/, "")}`;
    }

    private async _check(user: User, parentHid: string, action: CommentAction): Promise<void> {
        const roles = await user.getRoles();
        const permission = PermissionService.getInstance().createPermission({
            label: `Permission to ${action} comments of ${parentHid}`,
            type: "allow",
            schema: this._commentSchemaFor(parentHid),
            actions: [action],
        });
        PermissionService.getInstance().checkPermission(permission, roles);
    }

    /** Non-throwing permission check (for per-result filtering). */
    private _can(roles: Role[], schema: string, action: CommentAction): boolean {
        return Boolean(PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: `${schema}:${action}`, type: "allow", schema, actions: [action] }),
            roles,
        ).hasAccess());
    }

    /**
     * Filterable comment list. Each record is kept only if the caller may read
     * its content type (per-result). The filter is the generic herp filter —
     * `{ fields: { parent: { $eq: hid } } }` to scope to one content, or `{}`
     * for all comments (activity views).
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IComment>> {
        const roles = await args.user.getRoles();
        const comments = await CommentService.getInstance().list((args.filter?.fields ?? {}) as any);
        const data = comments.filter((c) => this._can(roles, this._commentSchemaFor(String(c.parent ?? "")), "read"));
        return { data, length: data.length };
    }

    /** Create a comment — requires Comment[…]:create; author is the caller.
     *  After saving, any @-mentions in the body fan out to per-role
     *  notifications deep-linking back to this comment. */
    public async createComment(args: {
        user: User; parentHid: string; body: string; mentions?: string[]; tenant?: string;
    }): Promise<IComment> {
        await this._check(args.user, args.parentHid, "create");
        const created = await CommentService.getInstance().create({
            parentHid: args.parentHid,
            body: args.body,
            author: args.user._hid.toString(),
            mentions: args.mentions,
            tenant: args.tenant,
        });
        await MentionNotificationService.getInstance().process({
            values: { body: args.body } as IValues,
            actor: args.user._hid.toString(),
            tenant: args.tenant,
            // Stable translation key; $author$/$content$ are filled on the client
            // (resolved from createdBy / source.contentId) so the key never churns.
            title: "New mention from: $author$ in $content$",
            message: args.body,
            // Deep-link target: the content + this comment. The client resolves
            // *how* to open it (the entity's default display), so no menu is
            // baked into the notification.
            source: { contentId: args.parentHid, elementId: String(created._hid ?? "") },
        });
        return created;
    }

    /** Edit a comment — requires Comment[…]:update AND being the author. */
    public async updateComment(args: {
        user: User; id: string; body?: string; mentions?: string[];
    }): Promise<IComment> {
        await this._loadOwnedComment(args.user, args.id, "update");
        return CommentService.getInstance().update(args.id, {
            body: args.body,
            mentions: args.mentions,
            updatedBy: args.user._hid.toString(),
        });
    }

    /** Delete a comment — requires Comment[…]:delete AND being the author. */
    public async deleteComment(args: { user: User; id: string }): Promise<IComment> {
        await this._loadOwnedComment(args.user, args.id, "delete");
        return CommentService.getInstance().remove(args.id, args.user._hid.toString());
    }

    /**
     * Load a comment, check the action permission against its parent's type,
     * and enforce that the caller is the author. Throws PermissionError otherwise.
     */
    private async _loadOwnedComment(user: User, id: string, action: CommentAction): Promise<IComment> {
        const comment = await CommentService.getInstance().getById(id);
        if (!comment) {
            throw new Error(`Comment ${id} not found`);
        }
        await this._check(user, String(comment.parent), action);
        if (String(comment.createdBy) !== user._hid.toString()) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Only the author may modify this comment",
                type: "allow",
                schema: this._commentSchemaFor(String(comment.parent)),
                actions: [action],
            }));
        }
        return comment;
    }
}

export default CommentResolver;
