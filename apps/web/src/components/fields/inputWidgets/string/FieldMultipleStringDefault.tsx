import type { IFieldsInputWidgetProps, IFieldString } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormActions } from '../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import { useT } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { getHid } from '../../../../utils/helper';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a multiple field of strings.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

function FieldMultipleStringDefault(props: IFieldsInputWidgetProps<Array<string>, IFieldString>) {
    const t = useT();
    const {  value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, overrides, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : value, [value]);
    const path = props.path ? props.path : [];
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value });
            return elementsCount + 1;
        });
    };

    const removeElement = (index: number) => {
        setNumberOfElements(elementsCount => {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
            return elementsCount - 1;
        });
    };

    const emptyOptions: Array<string> = [];
    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete
            multiple
            id={getHid(field._hid)}
            options={emptyOptions}
            value={fieldValue}
            freeSolo
            disabled={disabled}
            renderTags={(value: readonly string[], getTagProps) => value.map((option: string, index: number) => {
                const { key, ...tagProps } = getTagProps({ index });
                return <Chip key={key} {...tagProps} variant="outlined" label={option} onDelete={disabled ? undefined : () => { removeElement(index)}} />;
            })}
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