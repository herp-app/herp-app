import type { INotification, INotificationInstance } from 'herp-types';
import { atom } from 'jotai';

let idCounter: number = 0;
const MAX_NOTIFICATIONS = 50;

/** Base array of all notifications */
export const notificationsAtom = atom<INotificationInstance[]>([]);
notificationsAtom.debugLabel = 'Notifications';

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
