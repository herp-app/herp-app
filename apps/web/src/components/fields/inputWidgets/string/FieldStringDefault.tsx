import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, IconButton, Tooltip } from '@mui/material';
import LanguageIcon from '@mui/icons-material/Language';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import React from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { isOfType, getHid } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';
import DataInput from '../../dataInputField/DataInput';

/**
 * @file Default input widget of a string field.
 */

export interface IFieldStringDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    maxLength?: number;
}

function FieldStringDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget, formConfiguration } = props;
    const fieldValue: string = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    const allowDataInput = formConfiguration?.allowDataInput;

    const hideLabel = isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.hideLabel;
    const maxLength: number = isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    const disabled = isFieldInputDisabled(field, formConfiguration);

    const helperText = errorShow && error ? t(error, {"$max": maxLength}) :
        maxLength >= 0 ? t("$currentLength of $maxLength characters, $leftCharacters left", {"$maxLength": maxLength, "$currentLength": fieldValue.length, "$leftCharacters": maxLength - fieldValue.length})
        : field.description ? t(field.description) : "";

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    // format: url / email — an action button in the prefix so the value can be
    // opened right from the input (globe → website, envelope → mail draft).
    const format = (field.options as { format?: string } | undefined)?.format;
    if (format === "url" || format === "email") {
        const href = fieldValue
            ? (format === "email" ? `mailto:${fieldValue}` : (/^https?:\/\//i.test(fieldValue) ? fieldValue : `https://${fieldValue}`))
            : undefined;
        adornments.startAdornment = <InputAdornment position="start">
            <Tooltip title={format === "email" ? t("Write e-mail") : t("Open website")}>
                <span>
                    <IconButton
                        size="small"
                        edge="start"
                        tabIndex={-1}
                        disabled={!href}
                        component="a"
                        href={href ?? "#"}
                        {...(format === "url" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    >
                        {format === "email" ? <MailOutlineIcon fontSize="small" /> : <LanguageIcon fontSize="small" />}
                    </IconButton>
                </span>
            </Tooltip>
        </InputAdornment>;
    }

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const focusingAdornment = <InputAdornment position="end">
        <FieldFocusingUsers focusing={focusingUsers} />
    </InputAdornment>;

    if (allowDataInput) {
        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldStringDefault (DataInput)" />
            <DataInput
                onChange={(val) => onChange(val, path)}
                value={fieldValue}
                acceptData={field}
                label={hideLabel ? "" : t(field.label)}
                helperText={helperText}
                expressions={field.expressions}
                error={errorShow && !!error}
                required={!field.optional}
                disabled={disabled}
                scope={formConfiguration?.dataInputScope}
                endAdornment={<React.Fragment>
                    {adornments.endAdornment}
                    {focusingAdornment}
                </React.Fragment>}
            />
        </FieldEditedUsersDefaultWrapper>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringDefault" />
        <TextField
            id={getHid(field._hid)}
            label={hideLabel ? null : t(field.label)}
            required={!field.optional}
            disabled={disabled}
            error={errorShow && !!error}
            helperText={helperText}
            margin="normal"
            style={{width: "100%"}}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                onChange(e.target.value !== "" ? e.target.value : null, path);
            }}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { onBlur(e.target.value); }}
            onFocus={onFocus}
            value={fieldValue}
            InputProps={{
                ...adornments,
                endAdornment: (
                    <React.Fragment>
                        {adornments.endAdornment}
                        {focusingAdornment}
                    </React.Fragment>
                )
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

FieldStringDefault.hasDataInput = true;

export default FieldStringDefault;
