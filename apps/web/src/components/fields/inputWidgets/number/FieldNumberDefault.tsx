import { TextField, InputAdornment } from '@mui/material';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { t } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps } from '../../IFields';
import { IFieldNumber } from '../../types/IFieldNumber';

function FieldNumberDefault(props: IFieldsInputWidgetProps<number, IFieldNumber>) {
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    
    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={field._hid.toString()}
            label={t(field.label)}
            type="number"
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={(errorShow && error) ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{width: "100%"}}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange(e.target.value ? e.target.value : null, path);}} 
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { props.onBlur(e.target.value); }}
            onFocus={onFocus}
            value={fieldValue}
            InputProps={{
                ...adornments,
                endAdornment: (
                    <React.Fragment>
                        {adornments.endAdornment}
                        <InputAdornment position="end">
                            <FieldFocusingUsers focusing={focusingUsers} />
                        </InputAdornment>
                    </React.Fragment>
                )
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldNumberDefault;