import type { IUser, DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Avatar, Skeleton, Text } from 'herp-ui';
import { useMemo } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import { getHid, isOfType } from '../../../../utils/helper';
import useContentById from '../../../../utils/useContentById';
import { assetPreviewUrl } from '../../../assets/assetUtils';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldReferenceUser.module.css';

/**
 * @file Display widget of a user reference on herp-ui (Avatar, Text, Skeleton): the user's small
 * avatar (24px, picture or initial) with the real name beside it, or the avatar alone
 * (`hideUserName`). A skeleton while the user loads; nothing for a reference that cannot be loaded.
 */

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
        return <Skeleton variant="text" width="60%" />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceUser " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {reference && (
                    <span className={styles.user}>
                        <Avatar
                            size="small"
                            src={getHid(reference.avatar) ? assetPreviewUrl(getHid(reference.avatar)) : undefined}
                            alt={hideUserName ? reference.realName : ''}
                        >
                            {reference.realName[0]?.toUpperCase()}
                        </Avatar>
                        {!hideUserName && <Text variant="body" component="span" noWrap>{reference.realName}</Text>}
                    </span>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceUser;
