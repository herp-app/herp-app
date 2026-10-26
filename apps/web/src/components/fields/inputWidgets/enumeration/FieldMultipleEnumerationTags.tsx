import type { IFieldEnumeration, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormActions } from '../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import { useT } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { enumerationItemText } from '../../enumerationItemText';
import { getHid } from '../../../../utils/helper';

/**
 * @file Tags input widget of a multiple field of enumeration values.
 */

type Option = {
    key: string;
    label: string;
}

interface IFieldEnumerationTagsWidgetConfiguration extends IValues {
    colors: {[key: string]: string}
}

function FieldMultipleEnumerationTags(props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const t = useT();
    const {  value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, widget, overrides, formConfiguration } = props;
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : value, [value]);
    const path = props.path ? props.path : [];
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);
    const disabled = isFieldInputDisabled(field, formConfiguration);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value });
            return elementsCount + 1;
        });
    };

    const removeElement = (index: number) => {
        formActions.touched(path);
        setNumberOfElements(elementsCount => {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
            return elementsCount - 1;
        });
    };

    const itemField = field.items as IFieldEnumeration;
    const options = Object.entries(itemField.items).map(([key, label]) => ({key, label}));
    const values: Array<Option> = fieldValue.map(key => {
        const found = options.find(o => o.key === key);
        if (!found) return {key, label: key};
        
        return found;
    });
    

    const getChipBg = (option: Option): string => {
        const configured = widget?.configuration?.colors?.[option.key];
        if (configured) return configured;
        // Fallback: a color carried on the list item (options.itemsSource).
        const metaColor = itemField.itemsMeta?.[option.key]?.color;
        return typeof metaColor === "string" ? metaColor : "";
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete
            multiple
            id={getHid(field._hid)}
            options={options}
            getOptionLabel={(option) => enumerationItemText(itemField, option.key, t)}
            value={values}
            disableCloseOnSelect
            disabled={disabled}
            renderOption={(props, option, { selected }) => (
                <li {...props}>
                  <Chip 
                    label={enumerationItemText(itemField, option.key, t)}
                    variant={selected ? "filled" : "outlined"}
                    sx={{
                        backgroundColor: selected ? getChipBg(option) : "",
                        borderColor: !selected ? getChipBg(option) : "",
                        color: !selected ? getChipBg(option) : "",
                    }}
                  />
                </li>
              )}
            renderTags={(value, getTagProps) =>  value.map((option: Option, index: number) => {
                const { key, ...tagProps } = getTagProps({ index });
                return <Chip
                    key={key}
                    label={enumerationItemText(itemField, option.key, t)}
                    {...tagProps}
                    onDelete={disabled ? undefined : () => { removeElement(index)}}
                    color="default"
                    sx={{
                        backgroundColor: getChipBg(option),
                    }}
                    size={overrideProps?.size ? overrideProps.size : undefined}
                />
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
                        ...adornments,
                        ...params.InputProps,
                        endAdornment: (
                            <>
                                {adornments.endAdornment}
                                {params.InputProps.endAdornment}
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
                        // @ts-ignore
                        addElement(newValue[newValue.length - 1].key);
                    }
                    if (newValue.length <= fieldValue.length) {
                        // @ts-ignore
                        removeElement(newValue.length);
                    }
                }
            }}
        />
    </FieldEditedUsersDefaultWrapper>
    }

export default FieldMultipleEnumerationTags;