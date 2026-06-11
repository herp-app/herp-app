import type { INotificationRecord } from 'herp-types';
import React from 'react';
import { useSetAtom } from 'jotai';
import { useSocketListener } from '../../utils/socket/useSocketListener';
import { setServerNotificationsAtom } from './NotificationContext';

/**
 * Bridges the `/notifications` socket namespace into the notification atoms.
 * The server emits `init` (the caller's open notifications) on connect and again
 * whenever a notification for one of the user's roles is created. Renders
 * nothing — mounted alongside the bell.
 */
export default function NotificationSync() {
    const setServer = useSetAtom(setServerNotificationsAtom);
    // The first `init` is the backlog (load silently into history); later pushes
    // are live arrivals whose new unread entries should pop as a toast.
    const seenInitial = React.useRef(false);
    useSocketListener<{ init: INotificationRecord[] }, 'init'>(
        (records) => {
            const live = seenInitial.current;
            seenInitial.current = true;
            setServer({ records: records ?? [], live });
        },
        'init',
        '/notifications',
    );
    return null;
}
