import { IconButton, Badge, Popover } from "@mui/material";
import NotificationsIcon from '@mui/icons-material/Notifications';
import React from "react";
import { useAtomValue, useSetAtom } from "jotai";
import Axios from "axios";
import Config from "../../Config";
import { markAllReadAtom, notificationsAtom } from "./NotificationContext";
import NotificationHistory from "./NotificationHistory";
import NotificationSync from "./NotificationSync";

export default function NotificationBell () {

    const notifications = useAtomValue(notificationsAtom);
    const markAllRead = useSetAtom(markAllReadAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      setAnchorEl(event.currentTarget);
    };

    const handleClose = () => {
      setAnchorEl(null);
      // Closing the bell counts as "seen" — mark all read (sync the
      // server-backed ones) so the unread dots and the badge clear.
      notifications.forEach((n) => {
        if (n.serverId && !n.read) {
          Axios.patch(`${Config.backend_uri}/notifications/${n.serverId}/read`, { read: true }).catch(() => { /* best-effort */ });
        }
      });
      markAllRead();
    };
  
    const open = Boolean(anchorEl);
    const id = open ? 'simple-popover' : undefined;
    // Unread = backend hasn't marked it read (server-backed) / still active
    // (local), and it's sitting in the bell (hidden, not shown as a toast).
    const badgeContent = notifications.filter(notification =>
      notification.hidden && (notification.serverId ? !notification.read : !notification.closed)
    ).length;

    return <>
    {/* Pulls server notifications over the /notifications socket into the atoms. */}
    <NotificationSync />
    <IconButton color="inherit" onClick={handleClick} size="large">
        <Badge badgeContent={badgeContent} color="secondary">
            <NotificationsIcon />
        </Badge>
    </IconButton>

    <Popover
        id={id}
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'center',
        }}
        transformOrigin={{
        vertical: 'top',
        horizontal: 'center',
        }}
    >
        <NotificationHistory />
    </Popover>
    </>;
}