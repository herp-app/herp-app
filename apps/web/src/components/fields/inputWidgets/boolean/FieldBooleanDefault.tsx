import type { IFieldBoolean, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment, FormControl, FormLabel, FormControlLabel, FormGroup, Checkbox, FormHelperText } from '@mui/material';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import T,  { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';

/**
 * @file The default checkbox input of a boolean field. A value that is not there (undefined)
 * shows checked only for a real boolean `true` default. The form never seeds an unresolved `{{…}}`
 * default or an empty text (shared generateFieldState), so the box shows unchecked for them; any
 * other non-boolean default ('true' as text, 1) is seeded as itself, so this branch only shows it
 * where no form state was seeded — and unchecked, as it is no boolean. A value cleared on purpose
 * (null) shows unchecked — the form keeps that null instead of filling the default. Either way a
 * checked box would show a value the form never sends. A stored value shows as stored.
 */

interface IFieldBooleanDefaultConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldBooleanDefault(props: IFieldsInputWidgetProps<boolean, IFieldBoolean, IFieldWidget<IFieldBooleanDefaultConfiguration>>) {
    const t = useT();
    const {  value, field, onChange, error, errorShow, onBlur, editedUsers, overrides, path, widget, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const fieldValue: boolean = value === undefined ? field.defaultValue === true : value === null ? false : value;
    const overrideProps = getOverrides("TextField", overrides, path);
    
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <FormControl component="fieldset" id={getHid(field._hid)}  error={errorShow && error ? true : false} margin="normal">
            {field.description && !widget?.configuration?.hideLabel && <FormLabel 
                component="legend" 
                required={field.optional ? false : true}>
                    {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            </FormLabel>}
            <FormGroup aria-label="position" row>
            <FormControlLabel
                value="end"
                control={<Checkbox 
                    color="primary" 
                    disabled={disabled}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange(!fieldValue); onBlur(!fieldValue) }}
                    checked={fieldValue}
                    {...overrides?.props?.CheckBox ? overrides.props.CheckBox : {}}
                />}
                label={field.description ? t(field.description) : t(field.label)}
                labelPlacement="end"
            />
            {/* {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>} */}
            {errorShow && <FormHelperText>{error ? t(error) : ""}</FormHelperText>}
            </FormGroup>
        </FormControl>
    </FieldEditedUsersDefaultWrapper>   
}

export default FieldBooleanDefault;