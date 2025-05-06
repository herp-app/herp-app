import { Box } from "@mui/material";
import FieldEditedUsers from "./FieldEditedUsers";
import { IFormFieldState } from "herp-types";

type Props = {
    editors?: IFormFieldState["edits"];
    children: React.ReactNode;
}

export default function FieldEditedUsersDefaultWrapper (props: Props) {
    const {editors, children} = props;

    return <Box sx={{position: "relative"}}>
        {children}
        <Box sx={{position: "absolute", right: 10, bottom: -3}}>
            <FieldEditedUsers editors={editors} />
        </Box>
    </Box>

}