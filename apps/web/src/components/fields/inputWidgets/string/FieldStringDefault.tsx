import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import React from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { isOfType } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';

export interface IFieldStringDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    maxLength?: number;
}

function FieldStringDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget,  updating } = props;
    const fieldValue: string = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const maxLength: number = isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    
    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringDefault" />
        <TextField
            id={field._hid.toString()}
            label={isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.hideLabel ? null : t(field.label)}
            required={field.optional ? false : true}
            disabled={updating && field.protected}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error, {"$max": maxLength}) : 
                maxLength >= 0 ? t("$currentLength of $maxLength characters, $leftCharacters left", {"$maxLength": maxLength, "$currentLength": fieldValue.length, "$leftCharacters": maxLength - fieldValue.length})
                : field.description ? t(field.description) : ""}
            margin="normal"
            style={{width: "100%"}}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange((e.target.value !== "") ? e.target.value : null, path); }} 
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { onBlur(e.target.value); }}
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

export default FieldStringDefault;