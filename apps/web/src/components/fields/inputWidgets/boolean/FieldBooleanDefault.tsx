import { InputAdornment, FormControl, FormLabel, FormControlLabel, FormGroup, Checkbox, FormHelperText } from '@mui/material';
import React from 'react';
import { IValues } from '../../../../app/IApp';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import T,  { t } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldBoolean } from '../../types/IFieldBoolean';

interface IFieldBooleanDefaultConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldBooleanDefault(props: IFieldsInputWidgetProps<boolean, IFieldBoolean, IFieldWidget<IFieldBooleanDefaultConfiguration>>) {
    const {  value, field, onChange, error, errorShow, onBlur, editedUsers, overrides, path, widget } = props;
    const fieldValue: boolean = (value === null || value === undefined) ? field.defaultValue ? !!field.defaultValue : false : value;
    const overrideProps = getOverrides("TextField", overrides, path);
    
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <FormControl component="fieldset" id={field._hid.toString()}  error={errorShow && error ? true : false} margin="normal">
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