import { Typography } from '@mui/material';
import { Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import {IUser} from 'herp-types/src/dataTypes';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldReference } from '../../types/IFieldReference';
import UserAvatar from '../../../user/UserAvatar';
import { getHid, isOfType } from '../../../../utils/helper';
import useContentById from '../../../../utils/useContentById';

interface IFieldReferenceUserWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldReferenceUser(props: IFieldsDisplayWidgetProps<string | IUser, IFieldReference, IFieldWidget<IFieldReferenceUserWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const variant = configuration?.configuration.variant ? configuration.configuration.variant : "default";
    const {data: user} = useContentById<IUser>(value && !isOfType<IUser>(value, "_hid") ? getHid(value) : undefined, undefined, {staleTime: 1000 * 60 * 5});
    
    const reference = useMemo<IUser | undefined>(() => {
        if (isOfType<IUser>(value, "_hid")) {
            return value;
        }
        if (user) {
            return user;
        }
    }, [user, value]);

    if (field.reference.type !== "Content__system__users") {
        return <>This widget is only for User references</>
    }

    if (!value) {
        return null;
    }

    if (!reference) {
        return <Skeleton variant="rectangular" width="100%" height={10}/>;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceUser " />
        {!(display.hideLabel === true || configuration?.configuration?.hideLabel === true) && <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            <T>{field.label}</T>:
        </Typography>}
        <UserAvatar user={reference} />
    </div>;
}

export default FieldReferenceUser;