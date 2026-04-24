import type { IFormFieldState } from "herp-types";
import UserAvatar from "../../user/UserAvatar";
import { AvatarGroup } from "@mui/material";
import { useFormPresence, useFormUser } from "../formContext/FormContext";

type Props = {
    focusing?: IFormFieldState["focus"];
}

export default function FieldFocusingUsers (props: Props) {
    const {focusing} = props;
    const presence = useFormPresence();
    const user = useFormUser();

    if (!focusing || focusing.length <= 0) {
        return null;
    }

    return <AvatarGroup max={4}>
    {focusing.filter((focusedUser) => focusedUser.userId !== user._hid).map(({userId}) => {
        const resolvedUser = presence.find((presentUser) => presentUser.user._hid === userId);
        if (resolvedUser) {
            return <UserAvatar key={userId.toString()} user={resolvedUser.user} />
        }
        return null;
    })}
</AvatarGroup>;
}