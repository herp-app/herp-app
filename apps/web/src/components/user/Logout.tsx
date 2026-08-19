import { MenuItem } from "@mui/material";
import T from "../../components/translation/Translation";
import { useSetAtom } from "jotai";
import { logoutAtom } from "./UserContext";

const Logout = () => {
    const logout = useSetAtom(logoutAtom);

    const onClick = () => {
        logout("user");
    }

    return (
        <MenuItem
            onClick={onClick}
        >
            <T>Sign out</T>
        </MenuItem>
    )
}

export default Logout;