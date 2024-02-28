import { DesktopDatePicker } from '@mui/x-date-pickers';
import '@mui/lab';
import { TextField, InputAdornment, TextFieldProps } from '@mui/material';
import React from 'react';
import { IValues } from '../../../../app/IApp';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { t } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldDate } from '../../types/IFieldDate';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

interface IFieldDateDefaultConfiguration extends IValues {

}

function FieldDateDefault(props: IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IFieldDateDefaultConfiguration>>) {
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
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

    const onChangeHandler = (date: unknown, keyboardInputValue?: string | undefined) => {
        if (date instanceof Date) {
            if (!isNaN(date.getTime())) {
                if (formConfiguration.mode === "search") {
                    date.setHours(0, 0, 0);
                }
                onChange(date, path); 
                props.onBlur(date); 
            } else {
                onChange(null, path);
            }
        }
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DesktopDatePicker
            renderInput={(params: TextFieldProps) => 
                <TextField {...params}
                    id={field._hid.toString()}
                    required={field.optional ? false : true}
                    error={errorShow && error ? true : false}
                    helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                    margin="normal"
                    style={{width: "100%"}}
                    onBlur={(e: React.FocusEvent<HTMLInputElement>) => { 
                        props.onBlur(value); 
                    }}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
            }
            label={overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            onChange={onChangeHandler} 
            inputFormat="dd.MM.yyyy"
            mask='__.__.____'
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
            disabled={(field.protected || !!field.options?.disabled) && formConfiguration.mode !== "search"}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldDateDefault;