import {Chip, Grow } from "@mui/material";
import React from "react";
import { HerpId, IValues } from "../../../app/IApp";
import UserAvatar from "../../user/UserAvatar";
import useFormCollaboration from "../../../utils/socket/useFormCollaboration";

type Props = {
    collaborationId: string;
    formId: HerpId;
    initialContent?: IValues;
}

export default function FormCollaborationEditors (props: Props) {
    const { collaborationId, formId } = props;

    const [, presence] = useFormCollaboration({formId: formId.toString(), collaborationId});

    if (!presence) {
        return null;
    }

    return <div>
        {presence.map(({user}) => <React.Fragment key={user.email}>
            <Grow in={true}>
                <Chip avatar={<UserAvatar user={user} />} label={user.realName} />
            </Grow>
        </React.Fragment>)}
    </div>
}