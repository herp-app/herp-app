import type {IUser} from 'herp-types';
import type { IFieldMultiple, IFieldReference, IFieldsInputWidgetProps } from 'herp-types';
import { TextField, InputAdornment, CircularProgress, Chip } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useState } from 'react';
import { getHid, isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContent from '../../../../utils/useContent';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import UserAvatar from '../../../user/UserAvatar';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../../user/UserContext';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { showOnlyHumanUsersAtom } from '../../../../app/AppContext';
import { isHumanUser, isUserOfTypes } from '../../../../utils/userTypes';

/**
 * @file Input widget of a user reference (single or multiple): a user picker with avatars.
 */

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
    const isMultiple = props.field.fieldType === "multiple";
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const [open, setOpen] = React.useState(false);
    const [fieldValue, setFieldValue] = React.useState<Array<IUser>>([]);
    const overrideProps = getOverrides("TextField", overrides, path);
    const currentUser = useAtomValue(userAtom);
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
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

    // Match value with options to set the fieldValue as full IUser object
    React.useEffect(() => {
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
        if (isOfType<FieldMultiple>(props,  (p) => p.field.fieldType === "multiple")) {
            if (Array.isArray(newValue)) {
                if (newValue.length > fieldValue.length) {
                    // @ts-ignore
                    addElement(newValue[newValue.length - 1]._hid);
                }
                if (newValue.length <= fieldValue.length) {
                    // @ts-ignore
                    removeElement(newValue.length);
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
        setNumberOfElements(elementsCount => {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
            return elementsCount - 1;
        });
    };

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value });
            return elementsCount + 1;
        });
    };

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    if (
        (isOfType<FieldSingle>(props, (p) => p.field.fieldType === "reference") && props.field.reference.type !== "Content__system__users")
        || (isOfType<FieldMultiple>(props, (p) => p.field.fieldType === "multiple") && props.field.items.reference.type !== "Content__system__users")
    ) {
        return <>This widget is only for User references</>
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldReferenceUser" />
        <Autocomplete
            id={getHid(field._hid)}
            open={open}
            multiple
            onOpen={() => {
                setOpen(true);
            }}
            onClose={() => {
                setOpen(false);
            }}
            value={fieldValue ? fieldValue : []}
            isOptionEqualToValue={(option, value) => {
                return option._hid === value._hid;
            }}
            getOptionLabel={(option) => option.realName}
            renderOption={(props, option) => {
                return (
                  <Box component="li" {...props} key={option._hid}>
                    <UserAvatar sx={{width: 25, height: 25, mr: 2}} user={option} />  {option.realName}
                  </Box>
                );
              }}
            noOptionsText={t("No $reference to select.", {"$reference": field.label})}
            options={options ? options.data : []}
            loading={isLoading}
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={t(field.label)}
                    error={errorShow && error ? true : false}
                    helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                    InputProps={{
                    ...params.InputProps,
                    endAdornment: (
                        <React.Fragment>
                            <InputAdornment position="end">
                                <FieldFocusingUsers focusing={focusingUsers} />
                            </InputAdornment>
                            {adornments.endAdornment}
                            {!fieldValue.find(values => values._hid === getHid(currentUser)) && !disabled && <Chip size="small" label={t("Assign Me")} onClick={assignMe} />}
                            {isLoading ? <CircularProgress color="inherit" size={20} /> : null}
                            {params.InputProps.endAdornment}
                        </React.Fragment>
                        ),
                    }}
                    required={field.optional ? false : true}
                    margin="normal"
                    style={{width: "100%"}}
                    fullWidth
                    onBlur={onBlurHandler}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
            )}
            renderTags={(tagValue, getTagProps) =>
                tagValue.map((option, index) => {
                    const { key, ...tagProps } = getTagProps({ index });
                    return <Chip {...tagProps}
                        key={key}
                        avatar={<UserAvatar user={option} />}
                        label={option.realName}
                        onDelete={isMultiple && !disabled ? () => { removeElement(index)} : undefined}
                    />;
                })
              }
            onChange={(e, newValue) => onChangeHandler(newValue)} 
            disabled={disabled}
        />
    </FieldEditedUsersDefaultWrapper>
}

export default FieldReferenceUser;