import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormDispatch } from '../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import { IFieldsInputWidgetProps, IFieldWidget } from "../../IFields";
import T, { t } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { IFieldEnumeration } from '../../types/IFieldEnumeration';
import { IValues } from '../../../../app/IApp';
import { IFieldMultiple } from '../../types/IFieldMultiple';
import { getOverrides } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

type Option = {
    key: string;
    label: string;
}

interface IFieldEnumerationTagsWidgetConfiguration extends IValues {
    colors: {[key: string]: string}
}

function FieldMultipleEnumerationTags(props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const {  value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, widget, overrides } = props;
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

    const itemField = field.items as IFieldEnumeration;
    const options = Object.entries(itemField.items).map(([key, label]) => ({key, label}));
    const values: Array<Option> = fieldValue.map(key => {
        const found = options.find(o => o.key === key);
        if (!found) return {key, label: key};
        
        return found;
    });
    

    const getChipBg = (option: Option): string => {
        const found: [string, string] | undefined = widget?.configuration.colors ? Object.entries(widget.configuration.colors).find(([optionKey, color]) => optionKey === option.key) : ["", ""];
        return found ? found[1] : "";
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete
            multiple
            id={field._hid.toString()}
            options={options}
            getOptionLabel={(option) => option.label}
            value={values}
            disableCloseOnSelect
            renderOption={(props, option, { selected }) => (
                <li {...props}>
                  <Chip 
                    label={<T>{option.label}</T>}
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
                return <Chip 
                    label={<T>{option.label}</T>} 
                    {...getTagProps({ index })}
                    onDelete={() => { removeElement(index)}}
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