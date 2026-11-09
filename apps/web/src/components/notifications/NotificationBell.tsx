import { Badge, Icon, IconButton, Popover, Tooltip } from "herp-ui";
import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { markAllReadAtom, notificationsAtom } from "./NotificationContext";
import { markServerNotificationRead } from "./notificationsApi";
import NotificationHistory from "./NotificationHistory";
import NotificationSync from "./NotificationSync";
import { useT } from "../translation/Translation";

/**
 * @file The notification bell in the app bar on herp-ui (IconButton, Badge, Tooltip, Popover): the
 * number of unread notifications on the bell, the history in a popover; closing it marks all read.
 */

export default function NotificationBell () {
    const t = useT();
    const notifications = useAtomValue(notificationsAtom);
    const markAllRead = useSetAtom(markAllReadAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);

    const handleClose = () => {
      setAnchorEl(null);
      // Closing the bell counts as "seen" — mark all read (sync the
      // server-backed ones) so the unread dots and the badge clear.
      notifications.forEach((n) => {
        if (n.serverId && !n.read) markServerNotificationRead(n.serverId);
      });
      markAllRead();
    };

    // Unread = backend hasn't marked it read (server-backed) / still active
    // (local), and it's sitting in the bell (hidden, not shown as a toast).
    const badgeContent = notifications.filter(notification =>
      notification.hidden && (notification.serverId ? !notification.read : !notification.closed)
    ).length;

    return <>
    {/* Pulls server notifications over the /notifications socket into the atoms. */}
    <NotificationSync />
    <Tooltip title={t("Notifications")}>
        <IconButton color="inherit" size="large" aria-label={t("Notifications")} onClick={(event) => setAnchorEl(event.currentTarget)}>
            <Badge badgeContent={badgeContent} color="primary">
                <Icon name="notifications" size="lg" />
            </Badge>
        </IconButton>
    </Tooltip>

    <Popover open={anchorEl !== null} anchorEl={anchorEl} onClose={handleClose} placement="bottom" aria-label={t("Notifications")}>
        <NotificationHistory />
    </Popover>
    </>;
}
