import { atomWithStorage } from "jotai/utils";

/** User preference: mirror server notifications as native OS notifications.
 *  Persisted in localStorage; reactive so the UserMenu toggle stays in sync. */
export const browserNotificationsEnabledAtom = atomWithStorage<boolean>(
    "browserNotifications:enabled",
    false,
);

/** localStorage flag: the one-time "enable browser notifications?" inline
 *  prompt has been answered (enabled or dismissed) — don't show it again. */
const PROMPTED_KEY = "browserNotifications:prompted";

export function browserNotificationsSupported(): boolean {
    return typeof window !== "undefined" && "Notification" in window;
}

export function browserNotificationPermission(): NotificationPermission {
    return browserNotificationsSupported() ? Notification.permission : "denied";
}

/** Whether the one-time inline prompt was already answered. */
export function browserNotificationsPrompted(): boolean {
    try { return localStorage.getItem(PROMPTED_KEY) === "true"; } catch { return false; }
}

export function markBrowserNotificationsPrompted(): void {
    try { localStorage.setItem(PROMPTED_KEY, "true"); } catch { /* ignore */ }
}

/** Ask the browser for permission (must be called from a user gesture).
 *  Resolves to true when permission ends up granted. */
export async function requestBrowserNotificationPermission(): Promise<boolean> {
    if (!browserNotificationsSupported()) return false;
    try {
        const result = await Notification.requestPermission();
        return result === "granted";
    } catch {
        return false;
    }
}

/** Show a native OS notification (foreground only; no service worker). Caller
 *  decides whether to fire (enabled preference, tab focus). Silently no-ops if
 *  unsupported or permission isn't granted. */
export function showBrowserNotification(opts: {
    title: string;
    body?: string;
    tag?: string;
    onClick?: () => void;
}): void {
    if (!browserNotificationsSupported() || Notification.permission !== "granted") return;
    try {
        const notification = new Notification(opts.title, {
            body: opts.body,
            tag: opts.tag,
            icon: "/favicon.ico",
        });
        if (opts.onClick) {
            notification.onclick = () => {
                window.focus();
                opts.onClick?.();
                notification.close();
            };
        }
    } catch {
        /* construction can throw on some platforms — ignore */
    }
}
