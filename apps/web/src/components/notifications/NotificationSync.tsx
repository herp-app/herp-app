import type { INotificationRecord } from 'herp-types';
import React from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { resolve as resolveExpressions } from 'herp-expressions';
import { useSocketListener } from '../../utils/socket/useSocketListener';
import useTabNavigate from '../../app/tabs/useTabNavigate';
import { t } from '../translation/Translation';
import { addNotificationAtom, setServerNotificationsAtom } from './NotificationContext';
import {
    browserNotificationsEnabledAtom,
    browserNotificationsPrompted,
    browserNotificationsSupported,
    browserNotificationPermission,
    markBrowserNotificationsPrompted,
    requestBrowserNotificationPermission,
    showBrowserNotification,
} from './browserNotifications';

/** OS-notification title: type-specific label (no unresolved $placeholders$). */
function osTitle(record: INotificationRecord): string {
    if (record.type === 'mention') return t('New mention');
    const stripped = (record.title ?? '').replace(/\$[^$]+\$/g, '').replace(/\s+/g, ' ').trim();
    return stripped || t('Notification');
}

/** OS-notification body: resolved message excerpt. */
function osBody(record: INotificationRecord): string {
    let text = record.message ?? '';
    try { text = String(resolveExpressions(text, {})); } catch { /* keep raw */ }
    text = text.trim();
    return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/**
 * Bridges the `/notifications` socket namespace into the notification atoms.
 * The server emits `init` (the caller's open notifications) on connect and again
 * whenever a notification for one of the user's roles is created. Also mirrors
 * genuinely new live arrivals as native OS notifications (when enabled and the
 * tab is in the background), and shows the one-time "enable" inline prompt.
 * Renders nothing — mounted alongside the bell.
 */
export default function NotificationSync() {
    const setServer = useSetAtom(setServerNotificationsAtom);
    const addNotification = useSetAtom(addNotificationAtom);
    const setBrowserEnabled = useSetAtom(browserNotificationsEnabledAtom);
    const browserEnabled = useAtomValue(browserNotificationsEnabledAtom);
    const { goToContent } = useTabNavigate();

    // The first `init` is the backlog (load silently into history); later pushes
    // are live arrivals whose new unread entries pop a toast / OS notification.
    const seenInitial = React.useRef(false);
    // serverIds already seen — so OS notifications fire only for fresh arrivals.
    const seenIds = React.useRef<Set<string>>(new Set());

    useSocketListener<{ init: INotificationRecord[] }, 'init'>(
        (records) => {
            const live = seenInitial.current;
            seenInitial.current = true;
            const recs = records ?? [];

            // Mirror fresh, unread live arrivals as OS notifications — only when
            // enabled, permitted, and the tab is in the background (the in-app
            // toast covers the foreground case).
            if (
                live && browserEnabled &&
                browserNotificationPermission() === 'granted' &&
                typeof document !== 'undefined' && document.hidden
            ) {
                for (const r of recs) {
                    const id = String(r._hid);
                    if (seenIds.current.has(id) || r.read) continue;
                    const contentId = r.source?.contentId;
                    showBrowserNotification({
                        title: osTitle(r),
                        body: osBody(r),
                        tag: id,
                        onClick: contentId ? () => goToContent(contentId) : undefined,
                    });
                }
            }

            recs.forEach((r) => seenIds.current.add(String(r._hid)));
            setServer({ records: recs, live });
        },
        'init',
        '/notifications',
    );

    // One-time inline prompt offering to enable browser notifications.
    React.useEffect(() => {
        if (
            !browserNotificationsSupported() ||
            browserEnabled ||
            browserNotificationsPrompted() ||
            browserNotificationPermission() !== 'default'
        ) return;

        addNotification({
            title: 'Enable browser notifications',
            message: 'Get notified even when this tab is in the background.',
            severity: 'info',
            removeAfter: 'action',
            actions: [
                {
                    label: 'Enable',
                    onClick: (_id, close) => {
                        markBrowserNotificationsPrompted();
                        void requestBrowserNotificationPermission().then((granted) => {
                            if (granted) setBrowserEnabled(true);
                        });
                        close();
                    },
                },
                {
                    label: 'Not now',
                    onClick: (_id, close) => {
                        markBrowserNotificationsPrompted();
                        close();
                    },
                },
            ],
        });
        // Run once on mount.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return null;
}
