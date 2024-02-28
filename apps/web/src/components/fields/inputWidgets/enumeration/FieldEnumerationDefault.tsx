import { InputAdornment, FormControl, InputLabel, Select, MenuItem, FormHelperText } from '@mui/material';
import React from 'react';
import { IValues } from '../../../../app/IApp';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import T, { t } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldEnumeration } from '../../types/IFieldEnumeration';

export interface IFieldEnumerationDefaultConfiguration extends IValues {

}

function FieldEnumerationDefault(props: IFieldsInputWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultConfiguration>>) {
    const { value, field, onChange, error, errorShow, editedUsers, overrides } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("SelectField", overrides, path);

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const label = overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <FormControl 
            fullWidth={true} 
            margin="normal"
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
                {Object.entries(field.items).map(([key, value]) => <MenuItem key={key} value={key}>{t(value)}</MenuItem>)}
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