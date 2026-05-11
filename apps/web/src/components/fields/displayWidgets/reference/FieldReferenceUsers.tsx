import type { IUser, DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget, IValues, IFieldMultiple, IFieldReference } from 'herp-types';
import { AvatarGroup, Skeleton } from '@mui/material';
import { useEffect, useState } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import UserAvatar from '../../../user/UserAvatar';
import { isOfType } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldReferenceUsersWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    maxAvatars?: number;
}

function FieldReferenceUsers(props: IFieldsDisplayWidgetProps<Array<string | IUser>, IFieldMultiple<IFieldReference>, IFieldWidget<IFieldReferenceUsersWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const labelMode = resolveDisplayLabel(configuration, display);
    const [references, setReferences] = useState<Array<IUser>>([]);
    const [usersToLoad, setUsersToLoad] = useState<Array<string>>([]);

    const { data: loadedUsers } = useContent<IUser>(
        usersToLoad.length > 0 ? '/content/system/users' : undefined,
        {
            skip: 0,
            limit: 200,
            filter: { _hid: '', fields: { _hid: { $in: usersToLoad } } },
        },
        { staleTime: 1000 * 60 * 5 },
    );

    useEffect(() => {
        if (!value) {
            setReferences([]);
            setUsersToLoad([]);
            return;
        }
        const populatedUsers: Array<IUser> = [];
        const userToPopulate: Array<string> = [];
        for (const val of value) {
            if (isOfType<IUser>(val, 'email')) populatedUsers.push(val);
            else userToPopulate.push(val);
        }
        setReferences(populatedUsers);
        setUsersToLoad(userToPopulate);
    }, [value]);

    useEffect(() => {
        if (usersToLoad.length === 0 || !loadedUsers) return;
        setReferences((existing) => {
            const output = [...existing];
            for (const newUser of loadedUsers.data) {
                if (existing.some((exist) => exist._hid === newUser._hid)) continue;
                output.push(newUser);
            }
            return output;
        });
    }, [usersToLoad, loadedUsers]);

    if (field.items.reference.type !== 'Content__system__users') {
        return <>This widget is only for User references</>;
    }

    const hasValue = references.length > 0;

    if (value && value.length > 0 && references.length === 0) {
        return <Skeleton variant="circular" width={40} height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceUsers " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <AvatarGroup max={configuration?.configuration?.maxAvatars}>
                    {references.map((user) => <UserAvatar key={user._hid} user={user} />)}
                </AvatarGroup>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceUsers;
