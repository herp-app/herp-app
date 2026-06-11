import React from "react";
import { Menu, MenuItem, IconButton, Switch } from "@mui/material";
import Logout from "./Logout";
import AccountCircle from '@mui/icons-material/AccountCircle';
import T from "../../components/translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { userAtom } from "./UserContext";
import NotificationBell from "../notifications/NotificationBell";
import UserAvatar from "./UserAvatar";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import {
    browserNotificationsEnabledAtom,
    browserNotificationsSupported,
    markBrowserNotificationsPrompted,
    requestBrowserNotificationPermission,
} from "../notifications/browserNotifications";

const UserMenu = () => {
    const user = useAtomValue(userAtom);
    const [anchorEl, setAnchorEl] = React.useState(null);
    const isMenuOpen = Boolean(anchorEl);
    const { goCustom } = useTabNavigate();
    const browserEnabled = useAtomValue(browserNotificationsEnabledAtom);
    const setBrowserEnabled = useSetAtom(browserNotificationsEnabledAtom);

    // Toggle native OS notifications. Enabling requests permission (this click is
    // the required user gesture); also marks the one-time prompt as answered.
    async function toggleBrowserNotifications() {
        markBrowserNotificationsPrompted();
        if (browserEnabled) {
            setBrowserEnabled(false);
            return;
        }
        const granted = await requestBrowserNotificationPermission();
        setBrowserEnabled(granted);
    }

    function handleMenuClose() {
        setAnchorEl(null);
    }

    function openProfile() {
        goCustom("profile");
        setAnchorEl(null);
    }

    function openLogs() {
        goCustom("logs");
        setAnchorEl(null);
    }

    function handleProfileMenuOpen(event: any) {
        setAnchorEl(event.currentTarget);
    }


    const renderMenu = (
        <Menu
          anchorEl={anchorEl}
          anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          open={isMenuOpen}
          onClose={handleMenuClose}
        >
          <MenuItem onClick={openProfile}><T>My account</T> ({user.realName}) </MenuItem>
          <MenuItem onClick={openLogs}><T>Logs</T></MenuItem>
          {browserNotificationsSupported() && (
            <MenuItem onClick={toggleBrowserNotifications}>
              <T>Browser notifications</T>
              <Switch edge="end" checked={browserEnabled} sx={{ ml: "auto" }} />
            </MenuItem>
          )}
          <Logout />
        </Menu>
      );

    return <>
        <NotificationBell />


        <IconButton
            aria-owns={isMenuOpen ? 'material-appbar' : undefined}
            aria-haspopup="true"
            onClick={handleProfileMenuOpen}
            color="inherit"
            size="large">
          {user.avatar ? <UserAvatar user={user} sx={{"& img": {height: "100%"}}} /> : <AccountCircle />}
        </IconButton>
        {renderMenu}
    </>;
};

export default UserMenu;
