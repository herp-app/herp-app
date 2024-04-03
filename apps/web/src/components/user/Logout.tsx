import { useContext } from "react";
import { MenuItem } from "@mui/material";
import T from "../../components/translation/Translation";
import { UsersContext } from "./UserContext";

const Logout = () => {
    const { dispatch } = useContext(UsersContext);

    const onClick = () => {
        
        dispatch({type: "USER_LOGOUT"});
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