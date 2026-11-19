import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Button, IconButton } from "herp-ui";
import { TextField, InputAdornment } from '@mui/material';
import React, { useState }  from 'react';
import { useFormConfiguration } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a password field.
 */

interface IFieldPasswordDefaultConfiguration extends IValues {

}

function FieldPasswordDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldPasswordDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides } = props;
    const formConfiguration = useFormConfiguration();
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const [inputOpen, setInputOpen] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const overrideProps = getOverrides("TextField", overrides, path);

    const handleClickShowPassword = () => {
        setShowPassword((show) => !show);
    };

    const handleMouseDownPassword = (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
    };

    if (value !== undefined || !(formConfiguration && formConfiguration.mode === "edit") || inputOpen) {
        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <TextField
                id={getHid(field._hid)}
                label={t(field.label)}
                disabled={disabled}
                required={field.optional ? false : true}
                error={errorShow && error ? true : false}
                helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                margin="normal"
                style={{width: "100%"}}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange((e.target.value !== "") ? e.target.value : null, path); }} 
                onBlur={(e: React.FocusEvent<HTMLInputElement>) => { props.onBlur(e.target.value); }}
                onFocus={onFocus}
                value={fieldValue}
                type={showPassword ? 'text' : 'password'}
                InputProps={{
                    endAdornment: (
                        <React.Fragment>
                            <IconButton
                                aria-label="toggle password visibility"
                                onClick={handleClickShowPassword}
                                onMouseDown={handleMouseDownPassword}
                            >
                                {showPassword ? <Visibility /> : <VisibilityOff />}
                            </IconButton>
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

    return <>
        <TextField
            label={t(field.label)}
            required={field.optional ? false : true}
            helperText={errorShow && error ? t(error) : ""}
            margin="normal"
            style={{width: "100%"}}
            value="12345"
            type="password"
            disabled
            InputProps={{
                endAdornment: (<React.Fragment>
                    <Button
                        disabled={disabled}
                        onClick={() => setInputOpen(true)}
                    >
                        <T>Change</T>
                    </Button>
                </React.Fragment>)
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </>
}

export default FieldPasswordDefault;