import type { IFieldSecret, IFieldsInputWidgetProps, IFieldWidget, ISecretStatusValue, IValues, SecretOperation } from 'herp-types';
import { Button, IconButton } from "herp-ui";
import { isSecretOperation, isSecretStatusValue } from 'herp-types';
import { InputAdornment, TextField } from '@mui/material';
import React, { useEffect, useState } from 'react';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { useFormConfiguration } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a secret field. A read brings only the status of the stored value,
 * so the widget shows that and offers to replace or clear it. A typed value is sent as a set
 * operation on save; cancel brings the read status back, which keeps the stored value.
 */

interface IFieldSecretDefaultConfiguration extends IValues {

}

type SecretValue = ISecretStatusValue | SecretOperation | undefined | null;

function FieldSecretDefault(props: IFieldsInputWidgetProps<SecretValue, IFieldSecret, IFieldWidget<IFieldSecretDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides } = props;
    const formConfiguration = useFormConfiguration();
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);
    // What the read showed, to go back to on cancel: keeping it keeps the stored value. It follows
    // the value whenever that is a status or empty, e.g. after a save.
    const [readStatus, setReadStatus] = useState<ISecretStatusValue | undefined>(isSecretStatusValue(value) ? value : undefined);
    const [editing, setEditing] = useState(false);
    useEffect(() => {
        if (isSecretStatusValue(value)) {
            setReadStatus(value);
        } else if (value === undefined || value === null) {
            setReadStatus(undefined);
            setEditing(false);
        }
    }, [value]);
    const [showValue, setShowValue] = useState(false);

    const operation = isSecretOperation(value) ? value : undefined;
    const typed = operation?.$secret === 'set' ? operation.value : '';
    const restore = () => {
        setEditing(false);
        onChange(readStatus ?? null, path);
    };
    const helper = (text: string) => errorShow && error ? t(error) : text ? t(text) : field.description ? t(field.description) : "";

    if (operation?.$secret === 'clear') {
        return <TextField
            label={t(field.label)}
            margin="normal"
            style={{width: "100%"}}
            value=""
            disabled
            helperText={helper("The stored value is removed on save")}
            InputProps={{ endAdornment: <Button disabled={disabled} onClick={restore}><T>Undo</T></Button> }}
            {...overrideProps ? overrideProps : {}}
        />;
    }

    if (readStatus && !editing && !operation) {
        const unreadable = readStatus.$secretStatus === 'unreadable';
        return <TextField
            label={t(field.label)}
            margin="normal"
            style={{width: "100%"}}
            value="••••••••"
            type="text"
            disabled
            error={unreadable || (errorShow && !!error)}
            helperText={helper(unreadable ? "A value is stored but cannot be read; set it again" : "A value is stored")}
            InputProps={{
                endAdornment: <React.Fragment>
                    <Button disabled={disabled} onClick={() => setEditing(true)}><T>Replace</T></Button>
                    {field.optional && <Button disabled={disabled} onClick={() => onChange({ $secret: 'clear' }, path)}><T>Clear</T></Button>}
                </React.Fragment>,
            }}
            {...overrideProps ? overrideProps : {}}
        />;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={getHid(field._hid)}
            label={t(field.label)}
            disabled={disabled}
            required={!field.optional && !readStatus}
            error={errorShow && error ? true : false}
            helperText={helper("")}
            margin="normal"
            style={{width: "100%"}}
            autoComplete="new-password"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                onChange(e.target.value !== "" ? { $secret: 'set', value: e.target.value } : (readStatus ?? null), path);
            }}
            onBlur={() => { props.onBlur(value); }}
            onFocus={onFocus}
            value={typed}
            type={showValue ? 'text' : 'password'}
            InputProps={{
                endAdornment: <React.Fragment>
                    <IconButton aria-label="toggle value visibility" onClick={() => setShowValue((show) => !show)} onMouseDown={(e) => e.preventDefault()}>
                        {showValue ? <Visibility /> : <VisibilityOff />}
                    </IconButton>
                    {readStatus && <Button disabled={disabled} onClick={restore}><T>Cancel</T></Button>}
                    <InputAdornment position="end">
                        <FieldFocusingUsers focusing={focusingUsers} />
                    </InputAdornment>
                </React.Fragment>,
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldSecretDefault;
