import type { HerpId, IValues, IUser, IRole } from "./types.js";

/**
 * @file Notification contracts: a notification as the web shows it (instance), as it is authored,
 * persisted (the `system__notifications` record) and created through the api.
 */

export interface INotificationState {
    notifications: Array<INotificationInstance>;
}

export interface INotificationInstance extends INotification {
    id: number;
    closed: boolean; // Closed true means all activity for this notification is done and will not rise the badge of the notification bell
    hidden: boolean; //  hides the notification from the top left popup but adds a badge to notifications until its closed
    date: Date;
    modified: Date;
    /** Hid of the persisted notification record (server-backed). Set for
     *  notifications loaded from / pushed by the backend; absent for purely
     *  client-side ones. Used to mark-read / dismiss on the server. */
    serverId?: string;
    read?: boolean;
    /** Hid of the user that triggered the notification (createdBy). Resolved to
     *  a username for the "from: …" header. Every persisted notification has one. */
    author?: string;
    /** The kind of a persisted notification (the record's `type`), e.g. `mention`. */
    type?: string;
}

export interface INotification {
    message: string;
    title?: string;
    severity?: "success" | "warning" | "error" | "info";
    icon?: string;
    category?: string;
    sound?: boolean; // default true
    removeAfter?: "hovered" | "clicked" | "action" | number;
    actions?: Array<INotificationAction>;
    onClick?: (id: number, hide: () => void) => void;
    /** Persist this notification on the server (POST /api/notifications) in
     *  addition to showing it locally. Default false (e.g. the admin-reload
     *  toast needs no persistence). */
    persist?: boolean;
    /** Deep-link target — clicking the notification navigates here. */
    source?: INotificationSource;
}

export interface INotificationAction {
    label: string;
    onClick: (id: number, hide: () => void) => void;
}

/** Deep-link target carried by a persisted notification: which menu to open,
 *  which content to scope to, and an optional element (e.g. a comment hid) to
 *  scroll to / flash. */
export interface INotificationSource {
    menu?: string;
    contentId?: string;
    elementId?: string;
}

/**
 * A persisted notification (the `system__notifications` content entity).
 * Delivery is per-role: `recipientRole` is the role whose users receive it.
 * Reference fields are the populated form here; the API overrides them to hids.
 */
export interface INotificationRecord extends IValues {
    _hid: HerpId;
    recipientRole: IRole | HerpId;
    type?: string;
    title?: string;
    message: string;
    severity?: "success" | "warning" | "error" | "info";
    icon?: string;
    removeAfter?: "hovered" | "clicked" | "action" | number;
    source?: INotificationSource;
    mentions?: IUser[];
    read?: boolean;
    createdBy?: IUser | HerpId;
    createdAt?: Date;
    updatedBy?: IUser | HerpId;
    updatedAt?: Date;
    tenant?: string;
    deleted?: boolean;
}

/** Payload a client/app sends to create a notification (refs as hids). */
export interface INotificationInput {
    recipientRole: string;
    message: string;
    type?: string;
    title?: string;
    severity?: string;
    icon?: string;
    removeAfter?: string;
    source?: INotificationSource;
    mentions?: string[];
    /** Authoring user (createdBy); optional for system-generated notifications. */
    author?: string;
    tenant?: string;
}