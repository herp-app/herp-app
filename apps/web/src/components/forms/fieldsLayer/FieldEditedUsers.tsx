import type { IFormFieldState } from "herp-types";
import UserAvatar from "../../user/UserAvatar";
import { Avatar, AvatarGroup } from "@mui/material";
import EditIcon from '@mui/icons-material/Edit';
import { useFormCollaborators, useFormCollaborationId } from "../formContext/FormContext";
import { styled } from '@mui/material/styles';

const AvatarGroupSmall = styled(AvatarGroup)(({theme}) => ({
    "& > div": {
        width: theme.spacing(3),
        height: theme.spacing(3),
        fontSize: theme.spacing(2),
        "& > svg" : {
            fontSize: theme.spacing(2),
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
                return <UserAvatar key={index} user={resolvedUser.user} />
            }
            return null;
        }).reverse()}
    </AvatarGroupSmall>

}