import type { HerpId } from "herp-types";
import { Chip, Grow } from "@mui/material";
import React, { memo } from "react";
import UserAvatar from "../../user/UserAvatar";
import useFormCollaboration from "../../../utils/socket/useFormCollaboration";
import { useFormAllFields, useFormInitialValues } from "../formContext/FormContext";
import { useAtomValue } from "jotai";
import { showOnlyHumanUsersAtom } from "../../../app/AppContext";
import { isHumanUser } from "../../../utils/userTypes";

type Props = {
    collaborationId: string;
    formId: HerpId;
}

export default memo(function FormCollaborationEditors (props: Props) {
    const { collaborationId, formId } = props;

    const renderedFields = useFormAllFields();
    const initialValues = useFormInitialValues();
    const showOnlyHumanUsers = useAtomValue(showOnlyHumanUsersAtom);
    const { presence } = useFormCollaboration({
        formId: formId.toString(),
        collaborationId,
        initialContent: JSON.parse(JSON.stringify({
            initialContent: initialValues,
            renderedFields,
            collaborators: [],
        })),
    });

    if (!presence) {
        return null;
    }

    const visiblePresence = showOnlyHumanUsers
        ? presence.filter(p => isHumanUser(p.user))
        : presence;

    return <div>
        {visiblePresence.map(({user}) => <React.Fragment key={user.email}>
            <Grow in={true}>
                <Chip avatar={<UserAvatar user={user} />} label={user.realName} />
            </Grow>
        </React.Fragment>)}
    </div>
});