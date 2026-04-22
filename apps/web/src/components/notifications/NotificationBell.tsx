import { IconButton, Badge, Popover } from "@mui/material";
import NotificationsIcon from '@mui/icons-material/Notifications';
import React from "react";
import { useAtomValue } from "jotai";
import { notificationsAtom } from "./NotificationContext";
import NotificationHistory from "./NotificationHistory";

export default function NotificationBell () {

    const notifications = useAtomValue(notificationsAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      setAnchorEl(event.currentTarget);
    };
  
    const handleClose = () => {
      setAnchorEl(null);
    };
  
    const open = Boolean(anchorEl);
    const id = open ? 'simple-popover' : undefined;
    const badgeContent = notifications.filter(notification => !notification.closed && notification.hidden).length;

    return <>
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