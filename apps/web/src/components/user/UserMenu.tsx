import React from "react";
import { Divider, Icon, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, MenuSwitchItem, Tooltip } from "herp-ui";
import Logout from "./Logout";
import T, { useT } from "../../components/translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { userAtom } from "./UserContext";
import UserAvatar from "./UserAvatar";
import ConnectPhoneDialog from "./ConnectPhoneDialog";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import {
    browserNotificationsEnabledAtom,
    browserNotificationsSupported,
    markBrowserNotificationsPrompted,
    requestBrowserNotificationPermission,
} from "../notifications/browserNotifications";
import { setColorModePreference, useThemeDetector } from "../../utils/useThemeDetector";

/**
 * @file The user menu in the app bar on herp-ui (IconButton, Tooltip, Menu): account, connect phone,
 * logs, the dark mode and browser notifications switches (MenuSwitchItem: the row toggles, the menu
 * stays open) and sign out. Dark mode is the person's own choice, kept per browser (useThemeDetector). The inbox (tasks and notifications) sits before it, in the app bar.
 */

const UserMenu = () => {
    const t = useT();
    const user = useAtomValue(userAtom);
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
    const isMenuOpen = Boolean(anchorEl);
    const [connectPhoneOpen, setConnectPhoneOpen] = React.useState(false);
    const { goCustom } = useTabNavigate();
    const browserEnabled = useAtomValue(browserNotificationsEnabledAtom);
    const setBrowserEnabled = useSetAtom(browserNotificationsEnabledAtom);
    const darkMode = useThemeDetector();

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

    function openConnectPhone() {
        setConnectPhoneOpen(true);
        setAnchorEl(null);
    }

    function openLogs() {
        goCustom("logs");
        setAnchorEl(null);
    }

    function handleProfileMenuOpen(event: React.MouseEvent<HTMLElement>) {
        setAnchorEl(event.currentTarget);
    }


    const renderMenu = (
        <Menu open={isMenuOpen} anchorEl={anchorEl} onClose={handleMenuClose} placement="bottom-end" aria-label={t("Account")}>
          <MenuItem onClick={openProfile}>
            <ListItemIcon><Icon name="person_outline" size="md" /></ListItemIcon>
            <ListItemText primary={t("My account")} secondary={user.realName} />
          </MenuItem>
          <MenuItem onClick={openConnectPhone}>
            <ListItemIcon><Icon name="smartphone" size="md" /></ListItemIcon>
            <ListItemText><T>Connect phone</T></ListItemText>
          </MenuItem>
          <MenuItem onClick={openLogs}>
            <ListItemIcon><Icon name="receipt_long" size="md" /></ListItemIcon>
            <ListItemText><T>Logs</T></ListItemText>
          </MenuItem>
          <MenuSwitchItem checked={darkMode} onCheckedChange={(on) => setColorModePreference(on ? "dark" : "light")}>
            <ListItemIcon><Icon name="dark_mode" size="md" /></ListItemIcon>
            <ListItemText><T>Dark mode</T></ListItemText>
          </MenuSwitchItem>
          {browserNotificationsSupported() && (
            <MenuSwitchItem checked={browserEnabled} onCheckedChange={() => { void toggleBrowserNotifications(); }}>
              <ListItemIcon><Icon name="notifications_active" size="md" /></ListItemIcon>
              <ListItemText><T>Browser notifications</T></ListItemText>
            </MenuSwitchItem>
          )}
          <Divider />
          <Logout />
        </Menu>
      );

    return <>
        <Tooltip title={t("Account")}>
            <IconButton
                aria-haspopup="menu"
                aria-label={t("Account")}
                onClick={handleProfileMenuOpen}
                color="inherit"
                size="large">
              {user.avatar ? <UserAvatar user={user} sx={{
                  "& img": {height: "100%"},
                  // As large as the inbox bell next to it (24px icon), not MUI's 40px avatar.
                  width: "var(--herp-size-icon-lg)",
                  height: "var(--herp-size-icon-lg)",
                  fontSize: "var(--herp-text-label-size)",
                  fontWeight: "var(--herp-text-label-weight)",
                  // Like the outlined bell next to it: no fill, the initial and a ring in the bar's text colour,
                  // 2px like the stroke of the Material icons.
                  bgcolor: "transparent",
                  color: "inherit",
                  border: "2px solid currentColor",
                  boxSizing: "border-box",
              }} /> : <Icon name="account_circle" size="lg" />}
            </IconButton>
        </Tooltip>
        {renderMenu}
        {connectPhoneOpen && <ConnectPhoneDialog onClose={() => setConnectPhoneOpen(false)} />}
    </>;
};

export default UserMenu;
