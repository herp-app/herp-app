import type { IFormFieldState } from "herp-types";
import UserAvatar from "../../user/UserAvatar";
import { Avatar, AvatarGroup } from "@mui/material";
import EditIcon from '@mui/icons-material/Edit';
import { useFormCollaborators, useFormCollaborationId } from "../formContext/FormContext";
import { styled } from '@mui/material/styles';
import { useAtomValue } from "jotai";
import { showOnlyHumanUsersAtom } from "../../../app/AppContext";
import { isHumanUser } from "../../../utils/userTypes";

const AvatarGroupSmall = styled(AvatarGroup)(({theme}) => ({
    "& > div": {
        // 20px: the height of the label line they sit on (FieldEditedUsersDefault).
        width: theme.spacing(2.5),
        height: theme.spacing(2.5),
        fontSize: theme.spacing(1.5),
        "& > svg" : {
            fontSize: theme.spacing(1.5),
        }
    }
}))

type Props = {
    editors?: IFormFieldState["edits"];
}

export default function FieldEditedUsers (props: Props) {
    const {editors} = props;
    const collaborators = useFormCollaborators();
    const collaborationId = useFormCollaborationId();
    const showOnlyHumanUsers = useAtomValue(showOnlyHumanUsersAtom);

    if (!editors || editors.length <= 0 || !collaborationId) {
        return null;
    }

    return <AvatarGroupSmall max={4}>
        <Avatar>
            <EditIcon />
        </Avatar>
        {editors.map(({userId}, index) => {
            const resolvedUser = collaborators.find((presentUser) => presentUser.user._hid === userId);
            if (resolvedUser) {
                if (showOnlyHumanUsers && !isHumanUser(resolvedUser.user)) return null;
                return <UserAvatar key={index} user={resolvedUser.user} />
            }
            return null;
        }).reverse()}
    </AvatarGroupSmall>

}