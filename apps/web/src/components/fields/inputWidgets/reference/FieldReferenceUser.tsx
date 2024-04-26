import { TextField, InputAdornment, CircularProgress, Chip } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useContext, useState } from 'react';
import { getHid, isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContent from '../../../../utils/useContent';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormDispatch } from '../../../forms/formContext/FormContext';
import { t } from '../../../translation/Translation';
import {IUser} from 'herp-types/src/dataTypes';
import UserAvatar from '../../../user/UserAvatar';
import { UsersContext } from '../../../user/UserContext';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps } from '../../IFields';
import { IFieldMultiple } from '../../types/IFieldMultiple';
import { IFieldReference } from '../../types/IFieldReference';

type FieldSingle = IFieldsInputWidgetProps<string, IFieldReference>;
type FieldMultiple = IFieldsInputWidgetProps<Array<string>, IFieldMultiple<IFieldReference>>;

function FieldReferenceUser(props: FieldSingle |  FieldMultiple) {
    const {value, field, schemaPath, error, errorShow, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration } = props;
    const isMultiple = props.field.fieldType === "multiple";
    const [open, setOpen] = React.useState(false);
    const [fieldValue, setFieldValue] = React.useState<Array<IUser>>([]);
    const overrideProps = getOverrides("TextField", overrides, path);
    const {user: currentUser} = useContext(UsersContext);
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const setForm = useFormDispatch();
    const {data: options, isLoading} = useContent<IUser>(
        "/content/system/users",
        {
            populate: ["roles"]
        }
    );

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
        setForm({
            type: "TOUCHED",
            fieldPath: path,
        });
        setNumberOfElements(elementsCount => {
            setForm({
                type: "REMOVE_VALUE_FROM_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: [...path, index.toString()],
                 source: "local",
            });
            return elementsCount - 1
        });
    }

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            setForm({
                type: "ADD_VALUE_TO_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: [...path],
                 value,
                 source: "local",
            });
            return elementsCount + 1
        });
    }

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
            id={field._hid.toString()}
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
                            {!fieldValue.find(values => values._hid === getHid(currentUser)) && !(field.protected || !!field.options?.disabled) && <Chip size="small" label={t("Assign Me")} onClick={assignMe} />}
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
                tagValue.map((option, index) => (
                    <Chip {...getTagProps} 
                        key={option._hid} 
                        avatar={<UserAvatar user={option} />} 
                        label={option.realName} 
                        onDelete={isMultiple && !(field.protected || !!field.options?.disabled) ? () => { removeElement(index)} : undefined}
                    />
                ))
              }
            onChange={(e, newValue) => onChangeHandler(newValue)} 
            disabled={(field.protected || !!field.options?.disabled) && formConfiguration.mode !== "search"}
        />
    </FieldEditedUsersDefaultWrapper>
}

export default FieldReferenceUser;