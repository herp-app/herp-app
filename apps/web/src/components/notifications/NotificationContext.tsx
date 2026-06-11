import type { INotification, INotificationInstance, INotificationRecord } from 'herp-types';
import { atom } from 'jotai';
import { getHid } from '../../utils/helper';

let idCounter: number = 0;
const MAX_NOTIFICATIONS = 50;

/** Base array of all notifications */
export const notificationsAtom = atom<INotificationInstance[]>([]);
notificationsAtom.debugLabel = 'Notifications';

/** Map a persisted notification record onto a bell instance.
 *  `pop`=true lets a freshly-arrived, unread record show as a toast first
 *  (hidden=false); otherwise it goes straight to the history/badge. Read
 *  records always go to history. */
function recordToInstance(record: INotificationRecord, pop: boolean): INotificationInstance {
    const unread = !record.read;
    return {
        message: record.message,
        title: record.title,
        severity: record.severity,
        icon: record.icon,
        removeAfter: record.removeAfter,
        source: record.source,
        serverId: String(record._hid),
        author: record.createdBy ? getHid(record.createdBy as never) : undefined,
        read: !!record.read,
        id: idCounter++,
        closed: !!record.read,
        hidden: !(pop && unread),
        date: record.createdAt ? new Date(record.createdAt) : new Date(),
        modified: new Date(),
    };
}

/** Merge a fresh server list into the atom (driven by the /notifications
 *  socket). Existing server-backed instances keep their UI state (so a toast
 *  that is already showing / hidden isn't reset), records no longer present are
 *  dropped, and genuinely new ones are added. On a `live` push new unread
 *  records pop as a toast; on the initial load the backlog goes silently to
 *  history. Purely client-side notifications are untouched. */
export const setServerNotificationsAtom = atom(
    null,
    (get, set, payload: { records: INotificationRecord[]; live: boolean }) => {
        const current = get(notificationsAtom);
        const byId = new Map(
            current.filter((n) => n.serverId).map((n) => [String(n.serverId), n]),
        );
        const localOnly = current.filter((n) => !n.serverId);
        const server = (payload.records ?? []).map((record) => {
            const existing = byId.get(String(record._hid));
            if (existing) {
                // Keep UI state; only reflect a server-side read change.
                return {
                    ...existing,
                    read: !!record.read,
                    closed: existing.closed || !!record.read,
                };
            }
            return recordToInstance(record, payload.live);
        });
        set(notificationsAtom, [...server, ...localOnly]);
    },
);
setServerNotificationsAtom.debugLabel = 'Notifications:setServer';

/** Add a new notification (deduplicates same message in sequence) */
export const addNotificationAtom = atom(null, (get, set, notification: INotification) => {
    const current = get(notificationsAtom);
    const last = current[current.length - 1];

    // prevent spamming when the same message is still visible — once hidden/closed, allow it again
    if (last && !last.hidden && !last.closed && notification.message === last.message) return;

    const instance: INotificationInstance = {
        ...notification,
        id: idCounter++,
        closed: false,
        hidden: false,
        date: new Date(),
        modified: new Date(),
    };

    const next = [...current, instance];
    // Evict oldest closed notifications when exceeding limit
    if (next.length > MAX_NOTIFICATIONS) {
        const closedIdx = next.findIndex(n => n.closed);
        if (closedIdx !== -1) next.splice(closedIdx, 1);
    }
    set(notificationsAtom, next);
});
addNotificationAtom.debugLabel = 'Notifications:add';

/** Remove every notification from the bell (server-side deletion of the
 *  server-backed ones is fired by the caller before clearing). */
export const clearAllNotificationsAtom = atom(null, (_get, set) => {
    set(notificationsAtom, []);
});
clearAllNotificationsAtom.debugLabel = 'Notifications:clearAll';

/** Mark a single notification read (clears its unread dot / badge count).
 *  Server sync (PATCH) is fired by the caller. */
export const markReadAtom = atom(null, (get, set, id: number) => {
    set(notificationsAtom, get(notificationsAtom).map((n) =>
        n.id === id && !n.read
            // Read server-backed ones drop into the history section (closed);
            // local ones keep their closed state.
            ? { ...n, read: true, closed: n.serverId ? true : n.closed, modified: new Date() }
            : n
    ));
});
markReadAtom.debugLabel = 'Notifications:markRead';

/** Mark every notification read (used when the popover opens). Caller PATCHes
 *  the server-backed ones. */
export const markAllReadAtom = atom(null, (get, set) => {
    set(notificationsAtom, get(notificationsAtom).map((n) =>
        n.read ? n : { ...n, read: true, closed: n.serverId ? true : n.closed, modified: new Date() }
    ));
});
markAllReadAtom.debugLabel = 'Notifications:markAllRead';

/** Remove a single notification from the bell entirely (used by the per-item
 *  delete button; server-side deletion is fired by the caller beforehand). */
export const removeNotificationAtom = atom(null, (get, set, id: number) => {
    set(notificationsAtom, get(notificationsAtom).filter((n) => n.id !== id));
});
removeNotificationAtom.debugLabel = 'Notifications:remove';

/** Close a notification by id */
export const closeNotificationAtom = atom(null, (get, set, id: number) => {
    set(notificationsAtom, get(notificationsAtom).map(n =>
        n.id === id && !n.closed
            ? { ...n, closed: true, hidden: true, modified: new Date() }
            : n
    ));
});
closeNotificationAtom.debugLabel = 'Notifications:close';

/** Hide a notification by id (keeps it in history) */
export const hideNotificationAtom = atom(null, (get, set, id: number) => {
    set(notificationsAtom, get(notificationsAtom).map(n =>
        n.id === id && !n.closed
            ? { ...n, hidden: true, modified: new Date() }
            : n
    ));
});
hideNotificationAtom.debugLabel = 'Notifications:hide';
