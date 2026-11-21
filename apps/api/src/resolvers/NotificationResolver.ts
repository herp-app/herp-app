import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { INotificationSource } from "herp-types";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import NotificationService from "../system/notifications/NotificationService.js";
import type { INotificationInput, INotificationRecord } from "../system/notifications/NotificationService.js";
import UserService from "../system/user/UserService.js";
import User from "../system/user/User.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";

const NOTIFICATION_SCHEMA = "Notification";
const NOTIFICATION_ACTIONS = ["read", "create", "update", "delete"] as const;
type NotificationAction = typeof NOTIFICATION_ACTIONS[number];

/**
 * Permission layer for the Notification module. NotificationService is
 * permission-less; this resolver gates access via the `Notification` permission
 * and scopes every read/act to the caller's own roles — a notification is
 * delivered to a role, so a user may only see/act on notifications whose
 * `recipientRole` is one of their roles.
 */
class NotificationResolver {
    private static instance: NotificationResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        for (const action of NOTIFICATION_ACTIONS) {
            permissionService.register(permissionService.createPermission({
                label: `Permission to ${action} a Notification`,
                type: "allow",
                schema: NOTIFICATION_SCHEMA,
                actions: [action],
            }));
        }
    }

    public static getInstance(): NotificationResolver {
        if (!NotificationResolver.instance) {
            NotificationResolver.instance = new NotificationResolver();
        }
        return NotificationResolver.instance;
    }

    private async _check(user: User, action: NotificationAction): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(
            PermissionService.getInstance().createPermission({
                label: `Permission to ${action} a Notification`, type: "allow", schema: NOTIFICATION_SCHEMA, actions: [action],
            }),
            roles,
        );
    }

    /** Load a notification and enforce that its recipientRole is one of the
     *  caller's roles (delivery ownership). Throws PermissionError otherwise. */
    private async _loadOwned(user: User, id: string): Promise<INotificationRecord> {
        const notification = await NotificationService.getInstance().getById(id);
        if (!notification) { throw new Error(`Notification ${id} not found`); }
        const roleHids = user.roles.map((r) => String(r));
        if (!roleHids.includes(String(notification.recipientRole))) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Not a recipient of this notification", type: "allow", schema: NOTIFICATION_SCHEMA, actions: ["read"],
            }));
        }
        return notification;
    }

    /** The caller's open notifications (any of their roles, not soft-deleted). */
    public async list(args: { user: User }): Promise<IListResponse<INotificationRecord>> {
        await this._check(args.user, "read");
        const roleHids = args.user.roles.map((r) => String(r));
        if (roleHids.length === 0) { return { data: [], length: 0 }; }
        const data = await NotificationService.getInstance().list({
            recipientRole: { $in: roleHids },
            deleted: { $ne: true },
        });
        return { data, length: data.length };
    }

    /** Create a notification (UI-created persistent notifications / system use).
     *  Self-notifications (recipientRole is one of the caller's own roles) are
     *  always allowed — a user may persist a notification for themselves;
     *  targeting any other role requires the Notification:create permission. */
    public async createNotification(args: { user: User; input: INotificationInput }): Promise<INotificationRecord> {
        const selfTargeted = args.user.roles.map((r) => String(r)).includes(String(args.input.recipientRole));
        if (!selfTargeted) {
            await this._check(args.user, "create");
        }
        return NotificationService.getInstance().create({
            ...args.input,
            author: args.input.author ?? args.user._hid.toString(),
        });
    }

    /**
     * Deliver a notification to a SINGLE user, addressed by user hid. Since
     * notifications are role-scoped, we resolve the recipient's personal role
     * — the role whose `title` equals the user's `username` — and target
     * that. Lets an app (e.g. WebDAV) notify a user without knowing about
     * roles at all.
     *
     * Notifying oneself is always allowed; targeting a different user needs
     * the `Notification:create` permission (same rule as {@link createNotification}).
     */
    public async notifyUser(args: {
        user: User;
        /** Recipient user hid; omit to notify the calling user (self). */
        recipient?: string;
        message: string;
        severity?: string;
        title?: string;
        type?: string;
        source?: INotificationSource;
    }): Promise<INotificationRecord> {
        const recipientUser = !args.recipient || args.recipient === args.user._hid.toString()
            ? args.user
            : await UserService.getInstance().getUserById(args.recipient);
        const username = String((recipientUser.values as { username?: unknown }).username ?? "");
        const roles = await recipientUser.getRoles();
        const personalRole = roles.find((role) => role.title === username);
        if (!personalRole) {
            throw new NotFoundError({
                message: `User "${args.recipient}" has no personal role (a role titled "${username}") to deliver a notification to`,
            });
        }

        // Delegate to createNotification: its self-vs-permission check
        // (recipientRole ∈ the caller's roles) already covers both cases —
        // notifying oneself resolves to a role the caller holds (no grant), a
        // different user's personal role does not (needs Notification:create).
        return this.createNotification({
            user: args.user,
            input: {
                recipientRole: personalRole._hid.toString(),
                message: args.message,
                severity: args.severity,
                title: args.title,
                type: args.type,
                source: args.source,
                mentions: [recipientUser._hid.toString()],
            },
        });
    }

    /** Mark a notification read — only if the caller is a recipient. */
    public async markRead(args: { user: User; id: string; read?: boolean }): Promise<INotificationRecord> {
        await this._check(args.user, "update");
        await this._loadOwned(args.user, args.id);
        return NotificationService.getInstance().markRead(args.id, args.read ?? true);
    }

    /** Dismiss (soft-delete) a notification — only if the caller is a recipient.
     *  Clears it for everyone holding the role. */
    public async dismiss(args: { user: User; id: string }): Promise<INotificationRecord> {
        await this._check(args.user, "delete");
        await this._loadOwned(args.user, args.id);
        return NotificationService.getInstance().remove(args.id);
    }
}

export default NotificationResolver;
