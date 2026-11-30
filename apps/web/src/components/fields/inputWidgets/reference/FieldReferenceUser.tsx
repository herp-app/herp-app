import type {IUser} from 'herp-types';
import type { IFieldMultiple, IFieldReference, IFieldsInputWidgetProps } from 'herp-types';
import { Autocomplete, Avatar, Icon, IconButton, Stack, Tooltip } from 'herp-ui';
import React from 'react';
import { getHid, isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContent from '../../../../utils/useContent';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import { assetPreviewUrl } from '../../../assets/assetUtils';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../../user/UserContext';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import { showOnlyHumanUsersAtom } from '../../../../app/AppContext';
import { isHumanUser, isUserOfTypes } from '../../../../utils/userTypes';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Input widget of a user reference (single or multiple): a user picker with avatars, on
 * herp-ui's Autocomplete. A single reference shows the chosen user's avatar in the box, a multiple
 * one chips with avatars; "Assign me" adds the current user, a small person icon button in the box so
 * the chosen name keeps the room in a narrow column (designer, 2026-11-20). Honours the label placement like
 * FieldStringDefault and leaves the field description out in a `strip` wrapper.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

/** The outer spacing classes of the herp-ui field root, as in FieldStringDefault. */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

/** A user's small avatar: the profile picture's preview, the initial while it loads or fails. */
function UserChipAvatar({ user }: { user: Pick<IUser, "avatar" | "realName"> }) {
    const hid = getHid(user.avatar);
    return <Avatar size="small" src={hid ? assetPreviewUrl(hid) : undefined} alt="">{user.realName[0]?.toUpperCase()}</Avatar>;
}

type FieldSingle = IFieldsInputWidgetProps<string, IFieldReference>;
type FieldMultiple = IFieldsInputWidgetProps<Array<string>, IFieldMultiple<IFieldReference>>;

/**
 * `userTypes` limits the offered users to those types (a user without a type counts as human), for
 * a form that names them itself, such as the api key form (humans and technical users, no app
 * users). Without it the picker follows the app-wide human-only switch. Pass a stable array.
 */
type UserReferenceProps = (FieldSingle | FieldMultiple) & { userTypes?: ReadonlyArray<string> };

function FieldReferenceUser(props: UserReferenceProps) {
    const t = useT();
    const {value, field, schemaPath, error, errorShow, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, userTypes } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const isMultiple = props.field.fieldType === "multiple";
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const [fieldValue, setFieldValue] = React.useState<Array<IUser>>([]);
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    // A left label row labels the input (`<label htmlFor>`), so the widget drops its own label.
    const { externalLabel, compact } = useFieldPresentation();
    const currentUser = useAtomValue(userAtom);
    const formActions = useFormActions();
    const showOnlyHumanUsers = useAtomValue(showOnlyHumanUsersAtom);
    // The picker reads only _hid, realName, avatar and userType, so the roles are
    // not populated (the server leaves them out of other users' records anyway).
    const {data: rawOptions, isLoading} = useContent<IUser>("/content/system/users");
    const options = React.useMemo(() => {
        if (!rawOptions) return rawOptions;
        if (userTypes) return { ...rawOptions, data: rawOptions.data.filter((user) => isUserOfTypes(user, userTypes)) };
        if (!showOnlyHumanUsers) return rawOptions;
        return { ...rawOptions, data: rawOptions.data.filter(isHumanUser) };
    }, [rawOptions, showOnlyHumanUsers, userTypes]);

    // Match value with options to set the fieldValue as full IUser object. An empty value (cleared,
    // or reset by the form) empties it too, so the box and a later blur never bring the old user back.
    React.useEffect(() => {
        if (value === null || value === undefined || value === "") {
            setFieldValue([]);
            return;
        }
        if (!isMultiple && options && value && !Array.isArray(value)) {
            const foundOption = options.data.find(item => getHid(item) === value);
            setFieldValue(foundOption ? [foundOption] : []);
        }
        if (isMultiple && options && value && Array.isArray(value)) {
            let selectedUsers: Array<IUser> = [];
            for (const id of value) {
                const find = options.data.find(option => getHid(option) === getHid(id));
                if (find) selectedUsers.push(find);
            }
            setFieldValue(selectedUsers);
        }
    }, [setFieldValue, value, options, isMultiple]);

    const assignMe = () => {
        if (isOfType<FieldMultiple>(props,  (p) => p.field.fieldType === "multiple")) {
            props.onChange([...fieldValue.map(value => value._hid), currentUser._hid]);
        }

        if (isOfType<FieldSingle>(props, (p) => p.field.fieldType === "reference")) {
            props.onChange(currentUser._hid);
        }
    }

    const onChangeHandler = (newValue: IUser[]) => {
        if (isOfType<FieldSingle>(props, (p) => p.field.fieldType === "reference")) {
            const lastIndex = newValue.length - 1;
            props.onBlur(newValue.length > 0 ? newValue[lastIndex]._hid : null);
            props.onChange(newValue.length > 0 ? newValue[lastIndex]._hid : null);
        }
        if (isOfType<FieldMultiple>(props, (p) => p.field.fieldType === "multiple")) {
            // The Autocomplete reports the whole new list; the form takes one change at a time.
            const nextHids = newValue.map((user) => getHid(user));
            const removedIndex = fieldValue.findIndex((user) => !nextHids.includes(getHid(user)));
            if (removedIndex >= 0) {
                removeElement(removedIndex);
                return;
            }
            for (const user of newValue) {
                if (!fieldValue.some((chosen) => getHid(chosen) === getHid(user))) {
                    addElement(user._hid);
                }
            }
        }
    }

    const onBlurHandler = () => { 
        if (isOfType<FieldSingle>(props, (p) => p.field.fieldType === "reference")) {
            props.onBlur(fieldValue.length > 0 ? fieldValue[fieldValue.length - 1]._hid : null); 
        }
        if (isOfType<FieldMultiple>(props, (p) => p.field.fieldType === "multiple")) {
            props.onBlur([...fieldValue.map(val => val._hid)]);
        }
    }

    const removeElement = (index: number) => {
        formActions.touched(path);
        formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
    };

    const addElement = (value: string) => {
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value });
    };

    if (
        (isOfType<FieldSingle>(props, (p) => p.field.fieldType === "reference") && props.field.reference.type !== "Content__system__users")
        || (isOfType<FieldMultiple>(props, (p) => p.field.fieldType === "multiple") && props.field.items.reference.type !== "Content__system__users")
    ) {
        return <>This widget is only for User references</>
    }

    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";
    const invalid = !!(errorShow && error);
    const canAssignMe = !disabled && !fieldValue.find(user => user._hid === getHid(currentUser));
    const shared = {
        id: getHid(field._hid),
        className: (labelVisible ? labelledMarginClassName : marginClassName)[margin],
        label,
        hideLabel,
        placeholder: textFieldOverrides.props.placeholder,
        size: compact ? "small" as const : undefined,
        required: !field.optional,
        disabled,
        error: invalid,
        helperText: invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined,
        options: options ? options.data : [],
        loading: isLoading,
        loadingText: t("Loading…"),
        noOptionsText: t("No $reference to select.", {"$reference": field.label}),
        getOptionLabel: (user: IUser) => user.realName,
        getOptionKey: (user: IUser) => getHid(user),
        isOptionEqualToValue: (option: IUser, selected: IUser) => option._hid === selected._hid,
        renderOption: (user: IUser) => <Stack direction="row" spacing={1} alignItems="center" component="span">
            <UserChipAvatar user={user} />
            <span>{user.realName}</span>
        </Stack>,
        endAdornment: <>
            {suffix}
            <FieldFocusingUsers focusing={focusingUsers} />
            {canAssignMe && <Tooltip title={t("Assign Me")}>
                <IconButton size="small" aria-label={t("Assign Me")} onClick={assignMe}>
                    <Icon name="person_add" size="md" />
                </IconButton>
            </Tooltip>}
        </>,
        onBlur: onBlurHandler,
        onFocus,
        openLabel: t("Show options"),
        clearLabel: t("Clear"),
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldReferenceUser" />
        {isMultiple
            ? <Autocomplete<IUser>
                {...shared}
                multiple
                value={fieldValue}
                onChange={onChangeHandler}
                startAdornment={prefix}
                renderChipIcon={(user) => <UserChipAvatar user={user} />}
                getRemoveLabel={(name) => t("Remove $value", { "$value": name })}
                disableClearable
            />
            : <Autocomplete<IUser>
                {...shared}
                value={fieldValue[0] ?? null}
                onChange={(user) => onChangeHandler(user ? [user] : [])}
                startAdornment={fieldValue[0] ? <UserChipAvatar user={fieldValue[0]} /> : prefix}
            />}
    </FieldEditedUsersDefaultWrapper>
}

// Can drop its own label for a left label row: the container decides.
FieldReferenceUser.labelPlacement = 'inherit' as const;

export default FieldReferenceUser;