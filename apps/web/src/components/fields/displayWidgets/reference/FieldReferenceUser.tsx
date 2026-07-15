import type { IUser, DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Box, Skeleton, Typography } from '@mui/material';
import { useMemo } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import UserAvatar from '../../../user/UserAvatar';
import { getHid, isOfType } from '../../../../utils/helper';
import useContentById from '../../../../utils/useContentById';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldReferenceUserWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** Hide the user's name and render only the avatar. Default false (name is shown). */
    hideUserName?: boolean;
}

function FieldReferenceUser(props: IFieldsDisplayWidgetProps<string | IUser, IFieldReference, IFieldWidget<IFieldReferenceUserWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const labelMode = resolveDisplayLabel(configuration, display);
    const { data: user, isError } = useContentById<IUser>(
        value && !isOfType<IUser>(value, '_hid') ? getHid(value) : undefined,
        undefined,
        { staleTime: 1000 * 60 * 5, retry: false },
    );

    const reference = useMemo<IUser | undefined>(() => {
        if (isOfType<IUser>(value, '_hid')) return value;
        if (user) return user;
        return undefined;
    }, [user, value]);

    if (field.reference.type !== 'Content__system__users') {
        return <>This widget is only for User references</>;
    }

    const hasValue = !!reference;
    const hideUserName = !!configuration?.configuration?.hideUserName;

    // Show the skeleton only while the user is still loading. A failed fetch
    // (e.g. a dangling reference to a deleted user) resolves to nothing instead
    // of a perpetual skeleton.
    if (value && !reference && !isError) {
        return <Skeleton variant="rectangular" width="100%" height={10} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceUser " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {reference && (
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, verticalAlign: 'middle' }}>
                        <UserAvatar user={reference} />
                        {!hideUserName && <Typography variant="body2" component="span">{reference.realName}</Typography>}
                    </Box>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceUser;
