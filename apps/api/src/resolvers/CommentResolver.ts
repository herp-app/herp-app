import type { IFilter } from "../system/filters/Filter.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { IGuardViewer } from "../system/permissions/guardedEntities.js";
import type Role from "../system/user/Role.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import CommentService from "../system/comments/CommentService.js";
import type { IComment } from "../system/comments/CommentService.js";
import MentionNotificationService from "../system/notifications/MentionNotificationService.js";
import User from "../system/user/User.js";
import { viewerOf } from "../system/permissions/guardedEntities.js";
import ContentResolver from "./ContentResolver.js";
import ModulePermissionResolver from "./ModulePermissionResolver.js";
import { typeOfHidOrType } from "herp-types";

/**
 * @file The comment resolver. It checks the permissions of the Comment module and lets only the
 * author edit or delete a comment.
 */

/**
 * Comment permissions form their own hierarchy, mirroring Content (see
 * {@link ModulePermissionResolver}), with create / read / update / delete
 * actions. On top of the permission, edit and delete are restricted to the
 * comment's original author, and the comments of a record exist only for
 * those who may read the record itself.
 */
const COMMENT_ROOT = "Comment";
const COMMENT_ACTIONS = ["create", "read", "update", "delete"] as const;
type CommentAction = typeof COMMENT_ACTIONS[number];

/**
 * Permission layer for the Comment module. CommentService persists
 * (permission-less); this resolver gates access via the Comment hierarchy and
 * enforces author-only edit/delete.
 */
class CommentResolver extends ModulePermissionResolver<CommentAction> {
    private static instance: CommentResolver;

    private constructor() {
        super(COMMENT_ROOT, COMMENT_ACTIONS);
    }

    public static getInstance(): CommentResolver {
        if (!CommentResolver.instance) {
            CommentResolver.instance = new CommentResolver();
        }
        return CommentResolver.instance;
    }

    /**
     * Filterable comment list. Each record is kept only if the caller may read
     * comments of its content type and the record it hangs on (per-result, see
     * _parentReadable). The filter is the generic herp filter —
     * `{ fields: { parent: { $eq: hid } } }` to scope to one content, or `{}`
     * for all comments (activity views).
     */
    public async list(args: { user: User; filter?: IFilter }): Promise<IListResponse<IComment>> {
        const roles = await args.user.getRoles();
        const viewer = viewerOf(args.user, roles);
        const comments = await CommentService.getInstance().list((args.filter?.fields ?? {}) as any);
        const readable = new Map<string, boolean>();
        const data: IComment[] = [];
        for (const comment of comments) {
            const parent = String(comment.parent ?? "");
            if (!this.can(roles, parent, "read")) { continue; }
            if (!readable.has(parent)) {
                readable.set(parent, await this._parentReadable(roles, viewer, parent));
            }
            if (readable.get(parent)) {
                data.push(comment);
            }
        }
        return { data, length: data.length };
    }

    /** Create a comment — requires Comment[…]:create; author is the caller.
     *  After saving, any @-mentions in the body fan out to per-role
     *  notifications deep-linking back to this comment. */
    public async createComment(args: {
        user: User; parentHid: string; body: string; mentions?: string[]; tenant?: string;
    }): Promise<IComment> {
        await this.check(args.user, args.parentHid, "create");
        await this._assertParentReadable(args.user, args.parentHid);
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
        await this.check(user, String(comment.parent), action);
        await this._assertParentReadable(user, String(comment.parent));
        if (String(comment.createdBy) !== user._hid.toString()) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Only the author may modify this comment",
                type: "allow",
                schema: this.schemaFor(String(comment.parent)),
                actions: [action],
            }));
        }
        return comment;
    }

    /**
     * Whether the caller may read the record a comment hangs on, as a read of the record shows it
     * (see ContentResolver.historyReaderFor): the comments of a record they may not read — a type
     * they may not read, a record outside their own grant or a record filter, another user's api
     * key — do not exist for them, as its versions do not.
     */
    private async _parentReadable(roles: Array<Role>, viewer: IGuardViewer, parentHid: string): Promise<boolean> {
        const history = await ContentResolver.getInstance().historyReaderFor({ roles, viewer, parentHid });
        return history?.visible === true;
    }

    /** Throwing check: the caller may read the record a comment hangs on (see _parentReadable). */
    private async _assertParentReadable(user: User, parentHid: string): Promise<void> {
        const roles = await user.getRoles();
        if (!(await this._parentReadable(roles, viewerOf(user, roles), parentHid))) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: `Read the record ${parentHid} the comment belongs to`,
                type: "allow",
                schema: typeOfHidOrType(parentHid),
                actions: ["read"],
            }));
        }
    }
}

export default CommentResolver;
