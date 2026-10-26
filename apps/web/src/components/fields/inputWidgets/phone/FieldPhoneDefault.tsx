import type { IFieldPhone, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, IconButton, Tooltip } from '@mui/material';
import LocalPhoneOutlinedIcon from '@mui/icons-material/LocalPhoneOutlined';
import React from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a phone field.
 */

function FieldPhoneDefault(props: IFieldsInputWidgetProps<string, IFieldPhone, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const fieldValue: string = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldPhoneDefault" />
        <TextField
            id={getHid(field._hid)}
            label={t(field.label)}
            required={!field.optional}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            error={errorShow && !!error}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            style={{ width: "100%" }}
            value={fieldValue}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { onChange(e.target.value !== "" ? e.target.value : null, path); }}
            onBlur={() => { onBlur(fieldValue); }}
            onFocus={onFocus}
            InputProps={{
                startAdornment: (
                    <InputAdornment position="start">
                        <Tooltip title={t("Call")}>
                            <span>
                                <IconButton
                                    size="small"
                                    edge="start"
                                    tabIndex={-1}
                                    disabled={!fieldValue}
                                    component="a"
                                    href={fieldValue ? `tel:${fieldValue}` : "#"}
                                >
                                    <LocalPhoneOutlinedIcon fontSize="small" />
                                </IconButton>
                            </span>
                        </Tooltip>
                    </InputAdornment>
                ),
                endAdornment: (
                    <InputAdornment position="end">
                        <FieldFocusingUsers focusing={focusingUsers} />
                    </InputAdornment>
                ),
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldPhoneDefault;
