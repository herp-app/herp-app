import { MenuItem } from "@mui/material";
import T from "../../components/translation/Translation";
import { useUserDispatch } from "./UserContext";

const Logout = () => {
    const dispatch = useUserDispatch();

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