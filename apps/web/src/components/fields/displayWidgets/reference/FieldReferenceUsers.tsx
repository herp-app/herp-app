import { AvatarGroup, Typography } from '@mui/material';
import { Skeleton } from '@mui/material';
import { useEffect, useState } from 'react';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import {IUser} from 'herp-types/src/dataTypes';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldReference } from '../../types/IFieldReference';
import UserAvatar from '../../../user/UserAvatar';
import { isOfType } from '../../../../utils/helper';
import { IFieldMultiple } from '../../types/IFieldMultiple';
import useContent from '../../../../utils/useContent';

interface IFieldReferenceUsersWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
    maxAvatars?: number;
}

function FieldReferenceUsers(props: IFieldsDisplayWidgetProps<Array<string | IUser>, IFieldMultiple<IFieldReference>, IFieldWidget<IFieldReferenceUsersWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const [references, setReferences] = useState<Array<IUser>>([]);
    const [usersToLoad, setUsersToLoad] = useState<Array<string>>([]);
    const variant = configuration?.configuration.variant ? configuration.configuration.variant : "default";
    const {data: loadedUsers} = useContent<IUser>(
        usersToLoad.length > 0 ? `/content/system/users` : undefined,
        { 
            skip: 0,
            limit: 200,
            filter: {_hid: {$in: usersToLoad}}
        },
        {
            staleTime: 1000 * 60 * 5,
        },
    )

    // Split values into already IUsers or just strings to fetch content with the backend
    useEffect(() => {
        if (!value) {
            return;
        }

        let populatedUsers: Array<IUser> = []; 
        let userToPopulate: Array<string> = [];

        for (const val of value) {
            if (isOfType<IUser>(val, "email")) {
                populatedUsers.push(val);
            } else {
                userToPopulate.push(val);
            }
        }

        setReferences(populatedUsers);
        setUsersToLoad(userToPopulate);

    }, [value, setReferences, setUsersToLoad]);

    // Match missing content with data from backend
    useEffect(() => {
        if (usersToLoad.length === 0 || !loadedUsers) {
          return;
        }
    
        setReferences(existing => {
            let output = [...existing];
            for (const newUser of loadedUsers.data) {
                const alreadyThere = existing.find(exist => exist._hid === newUser._hid);
                if (alreadyThere) {
                    continue;
                }

                output.push(newUser);
            }
            
            return output;
        });
    }, [usersToLoad, loadedUsers]);

    if (field.items.reference.type !== "Content__system__users") {
        return <>This widget is only for User references</>
    }

    if (!value) {
        return null;
    }


    if (references.length === 0 && value) {
        return <Skeleton variant="circular" width={40} height={40}/>;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceUser " />
        {!(display.hideLabel === true || configuration?.configuration?.hideLabel === true) && <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            <T>{field.label}</T>:
        </Typography>}
        <AvatarGroup max={configuration?.configuration.maxAvatars}>

            {references.map(user => <UserAvatar key={user._hid} user={user} />)}

        </AvatarGroup>
    </div>;
}

export default FieldReferenceUsers;