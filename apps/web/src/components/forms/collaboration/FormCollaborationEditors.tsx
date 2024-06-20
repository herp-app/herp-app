import {Chip, Grow } from "@mui/material";
import React, { useEffect } from "react";
import { HerpId, IValues } from "../../../app/IApp";
import { useNotificationDispatch } from "../../notifications/NotificationContext";
import UserAvatar from "../../user/UserAvatar";
import { useFormDispatch, useFormState } from "../formContext/FormContext";
import useFormCollaboration from "../../../utils/socket/useFormCollaboration";
import { render } from "@testing-library/react";


type Props = {
    collaborationId: string;
    formId: HerpId;
    initialContent?: IValues;
}

export default function FormCollaborationEditors (props: Props) {
    const { collaborationId, formId, initialContent } = props;

    const notify = useNotificationDispatch();

    useEffect(() => () => {console.log("Ummount FCE")}, []);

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