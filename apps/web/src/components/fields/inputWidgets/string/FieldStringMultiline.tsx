import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';

/**
 * @file Multiline input widget of a string field.
 */

interface IFieldStringMultilineConfiguration extends IValues {
    minRows?: number;
    maxRows?: number;
    autoResize?: boolean
}

function FieldStringMultiline(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMultilineConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, widget, overrides, formConfiguration } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);
    
    const minRows = widget?.configuration?.minRows ? widget.configuration.minRows : 1;
    const maxRows = widget?.configuration?.maxRows ? widget.configuration.maxRows : undefined;
    const autoResize: boolean = widget?.configuration?.autoResize ? widget.configuration.autoResize : true;

    let adornments: { startAdornment?: React.ReactElement, endAdornment?: React.ReactElement} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    
    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            disabled={isFieldInputDisabled(field, formConfiguration)}
            id={getHid(field._hid)}
            label={t(field.label)}
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{width: "100%"}}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange((e.target.value !== "") ? e.target.value : null, path); }} 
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
            multiline
            minRows={autoResize ? minRows : undefined}
            rows={!autoResize ? minRows : undefined}
            maxRows={autoResize ? maxRows : undefined}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringMultiline;