import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormDispatch } from '../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import { IFieldsInputWidgetProps } from "../../IFields";
import { t } from '../../../translation/Translation';
import { IFieldString } from '../../types/IFieldString';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { getOverrides } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

function FieldMultipleStringDefault(props: IFieldsInputWidgetProps<Array<string>, IFieldString>) {
    const {  value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, overrides } = props;
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : value, [value]);
    const path = props.path ? props.path : [];
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const setForm = useFormDispatch();
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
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

    const removeElement = (index: number) => {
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

    const emptyOptions: Array<string> = [];
    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete
            multiple
            id={field._hid.toString()}
            options={emptyOptions}
            value={fieldValue}
            freeSolo
            renderTags={(value: readonly string[], getTagProps) => value.map((option: string, index: number) => <Chip {...getTagProps({ index })} variant="outlined" label={option}  onDelete={() => { removeElement(index)}} />)}
            renderInput={(params) => (
                <TextField 
                    {...params} 
                    required={field.optional ? false : true} 
                    error={errorShow && error ? true : false} 
                    helperText={errorShow && error ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : field.description ? t(field.description) : ""} 
                    margin="normal" 
                    label={t(field.label)}  
                    onBlur={() => { onBlur([...fieldValue]);}}
                    onFocus={onFocus}
                    InputProps={{
                        ...params.InputProps,
                        startAdornment: (
                            <>
                                {adornments.startAdornment}
                                {params.InputProps.startAdornment}
                            </>
                        ),
                        endAdornment: (
                            <>
                                {adornments.endAdornment}
                                <InputAdornment position="end">
                                    <FieldFocusingUsers focusing={focusingUsers} />
                                </InputAdornment>
                            </>
                        )
                    }}
                    {...overrideProps ? overrideProps : {}}
                />
            )}
            onChange={(event: any, newValue) => { 
                if (Array.isArray(newValue)) {
                    if (newValue.length > fieldValue.length) {
                        addElement(newValue[newValue.length - 1]);
                    }
                    if (newValue.length <= fieldValue.length) {
                        removeElement(newValue.length);
                    }
                }
            }}
            disableClearable={false}
        />
    </FieldEditedUsersDefaultWrapper>
    }

export default FieldMultipleStringDefault;