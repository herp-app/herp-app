import type { IFieldEnumeration, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment, FormControl, InputLabel, Select, MenuItem, FormHelperText, Autocomplete, TextField } from '@mui/material';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import T, { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { enumerationItemText } from '../../enumerationItemText';
export interface IFieldEnumerationDefaultConfiguration extends IValues {

}

function FieldEnumerationDefault(props: IFieldsInputWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, overrides, formConfiguration } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("SelectField", overrides, path);
    const disabled = isFieldInputDisabled(field, formConfiguration);

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const label = overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>;

    const itemKeys = Object.keys(field.items ?? {});
    const textOverrideProps = getOverrides("TextField", overrides, path);

    // Long lists (countries, timezones, units, …) are unusable as a plain
    // select — switch to a searchable autocomplete from this size on.
    if (itemKeys.length > 15) {
        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <Autocomplete
                id={`${field.name}-autocomplete`}
                options={itemKeys}
                value={fieldValue === "" ? null : fieldValue}
                getOptionLabel={(key) => enumerationItemText(field, key, t)}
                onChange={(_, newValue) => { onChange(newValue ?? null, path); }}
                onBlur={() => { props.onBlur(fieldValue); }}
                disabled={disabled}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={typeof label === "string" ? label : t(field.label)}
                        required={field.optional ? false : true}
                        error={errorShow && error ? true : false}
                        helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                        margin="normal"
                        {...textOverrideProps ? textOverrideProps : {}}
                    />
                )}
            />
        </FieldEditedUsersDefaultWrapper>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <FormControl 
            fullWidth={true} 
            margin="normal"
            disabled={disabled}
        >
            <InputLabel 
                id={`${field.name}-label`}
                required={field.optional ? false : true}
                size="small"
                error={errorShow && error ? true : false}
            >
                 {label}
            </InputLabel>
            <Select
                labelId={`${field.name}-label`}
                id={`${field.name}-select-helper`}
                value={fieldValue}
                onChange={(e) => { onChange((e.target.value !== "") ? e.target.value as string : null, path); }}
                onBlur={(e: React.FocusEvent<{ name?: string, value: string }>) => { props.onBlur(e.target.value); }}
                error={errorShow && error ? true : false}
                required={field.optional ? false : true}
                label={label}
                {...overrideProps ? overrideProps : {}}
            >
                {field.optional &&<MenuItem value="">
                    <em>None</em>
                </MenuItem>}
                {Object.keys(field.items ?? {}).map((key) => <MenuItem key={key} value={key}>{enumerationItemText(field, key, t)}</MenuItem>)}
            </Select>
            {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
            <FormHelperText
                error={errorShow && error ? true : false}
            >
                {errorShow && error ? t(error) : ""}
            </FormHelperText>
        </FormControl>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldEnumerationDefault;