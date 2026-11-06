import type { HerpId } from "herp-types";
import { Chip, Grow } from "@mui/material";
import React, { memo } from "react";
import UserAvatar from "../../user/UserAvatar";
import useFormCollaboration, { withoutSecretValues } from "../../../utils/socket/useFormCollaboration";
import { useFormAllFields, useFormInitialValues } from "../formContext/FormContext";
import { useAtomValue } from "jotai";
import { showOnlyHumanUsersAtom } from "../../../app/AppContext";
import { isHumanUser } from "../../../utils/userTypes";
import { getHid } from "../../../utils/helper";

/**
 * @file The avatars of the users editing the same form, and the hook that joins the form to its
 * collaboration room, seeded without typed secret values.
 */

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
            renderedFields: withoutSecretValues(renderedFields),
            collaborators: [],
        })),
    });

    if (!presence) {
        return null;
    }

    const visiblePresence = showOnlyHumanUsers
        ? presence.filter(p => isHumanUser(p.user))
        : presence;

    // Keyed by the user's hid: every presence entry carries it, whereas the email
    // is a directory field the payload need not include.
    return <div>
        {visiblePresence.map(({user}) => <React.Fragment key={getHid(user)}>
            <Grow in={true}>
                <Chip avatar={<UserAvatar user={user} />} label={user.realName} />
            </Grow>
        </React.Fragment>)}
    </div>
});