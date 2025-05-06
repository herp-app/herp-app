
export interface INotificationState {
    notifications: Array<INotificationInstance>;
}

export interface INotificationInstance extends INotification {
    id: number;
    closed: boolean; // Closed true means all activity for this notification is done and will not rise the badge of the notification bell
    hidden: boolean; //  hides the notification from the top left popup but adds a badge to notifications until its closed
    date: Date;
    modified: Date;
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
}

export interface INotificationAction {
    label: string;
    onClick: (id: number, hide: () => void) => void;
}