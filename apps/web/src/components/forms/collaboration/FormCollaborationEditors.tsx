import {Chip, Grow } from "@mui/material";
import React, { memo } from "react";
import { HerpId } from "../../../app/IApp";
import UserAvatar from "../../user/UserAvatar";
import useFormCollaboration from "../../../utils/socket/useFormCollaboration";
import { useFormState } from "../formContext/FormContext";

type Props = {
    collaborationId: string;
    formId: HerpId;
}

export default memo(function FormCollaborationEditors (props: Props) {
    const { collaborationId, formId } = props;

    const {renderedFields, initialValues} = useFormState();
    const [, presence] = useFormCollaboration({
        formId: formId.toString(), 
        collaborationId, 
        initialContent: JSON.parse(JSON.stringify({
            initialValues,
            renderedFields,
            collaborators: [],
            meta: {
                formId: formId.toString(),
                collaborationId,
            }
        })),
    });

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
});