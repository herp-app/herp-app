import { Icon, ListItemIcon, ListItemText, MenuItem } from "herp-ui";
import T from "../../components/translation/Translation";
import { useSetAtom } from "jotai";
import { logoutAtom } from "./UserContext";

/**
 * @file The "Sign out" entry of the user menu, a herp-ui MenuItem.
 */

const Logout = () => {
    const logout = useSetAtom(logoutAtom);

    return (
        <MenuItem onClick={() => logout("user")}>
            <ListItemIcon><Icon name="logout" size="md" /></ListItemIcon>
            <ListItemText><T>Sign out</T></ListItemText>
        </MenuItem>
    )
}

export default Logout;
