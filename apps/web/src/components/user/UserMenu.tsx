import React from "react";
import { Menu, MenuItem, IconButton } from "@mui/material";
import Logout from "./Logout";
import AccountCircle from '@mui/icons-material/AccountCircle';
import { useNavigate } from "react-router-dom";
import T from "../../components/translation/Translation";
import { useAtomValue } from "jotai";
import { userAtom } from "./UserContext";
import NotificationBell from "../notifications/NotificationBell";
import UserAvatar from "./UserAvatar";

const UserMenu = () => {
    // create a global store to store the state
    const user = useAtomValue(userAtom);
    const [anchorEl, setAnchorEl] = React.useState(null);
    const isMenuOpen = Boolean(anchorEl);
    const navigate = useNavigate();

    function handleMenuClose() {
        setAnchorEl(null);
    }

    function openProfile() {
        navigate("/admin/usersAndRoles/users/usersEdit/" + user._hid);
        setAnchorEl(null);
    }

    function openLogs() {
        navigate("/logs");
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