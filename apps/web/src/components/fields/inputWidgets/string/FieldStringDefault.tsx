import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment } from '@mui/material';
import { Icon, IconButton, TextField, Tooltip } from 'herp-ui';
import React from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { isOfType, getHid } from '../../../../utils/helper';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import HtmlComment from '../../../../utils/HtmlComment';
import DataInput from '../../dataInputField/DataInput';
import styles from '../inputSpacing.module.css';
import { useFieldPresentation } from '../../fieldPresentation';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a string field. Honours the label placement (in a left label row the
 * row labels the input and the widget drops its own label) and renders a compact input in a
 * `strip` wrapper (the `compact` presentation flag), there without the field description.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

export interface IFieldStringDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    maxLength?: number;
}

/** The class giving the TextField root its outer spacing; `none` needs none (the root has no margin). */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

/** The same spacing while the label shows: the label above the box takes the top space itself. */
const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

function FieldStringDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides, widget, formConfiguration } = props;
    const fieldValue: string = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const textFieldOverrides = getTextFieldOverrides(overrides, path);

    const allowDataInput = formConfiguration?.allowDataInput;

    // The row of a left-placed label labels the input (`<label htmlFor>`), so the widget drops its own.
    const { externalLabel, compact } = useFieldPresentation();
    const configHideLabel = isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.hideLabel;
    const hideLabel = configHideLabel || externalLabel;
    const maxLength: number = isOfType<IFieldWidget>(widget, "widgetType") && widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    const disabled = isFieldInputDisabled(field, formConfiguration);

    const helperText = errorShow && error ? t(error, {"$max": maxLength}) :
        maxLength >= 0 ? t("$currentLength of $maxLength characters, $leftCharacters left", {"$maxLength": maxLength, "$currentLength": fieldValue.length, "$leftCharacters": maxLength - fieldValue.length})
        : field.description && !compact ? t(field.description) : "";

    const { prefix, suffix } = useFieldAffixes(field);

    if (allowDataInput) {
        // DataInput is still MUI, so its end adornments keep MUI's InputAdornment.
        const suffixAdornment = suffix ? <InputAdornment position="end">{suffix}</InputAdornment> : undefined;
        const focusingAdornment = <InputAdornment position="end">
            <FieldFocusingUsers focusing={focusingUsers} />
        </InputAdornment>;

        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldStringDefault (DataInput)" />
            <DataInput
                onChange={(val) => onChange(val, path)}
                value={fieldValue}
                acceptData={field}
                label={hideLabel ? "" : t(field.label)}
                ariaLabel={t(field.label)}
                helperText={helperText}
                expressions={field.expressions}
                error={errorShow && !!error}
                required={!field.optional}
                disabled={disabled}
                scope={formConfiguration?.dataInputScope}
                endAdornment={<React.Fragment>
                    {suffixAdornment}
                    {focusingAdornment}
                </React.Fragment>}
            />
        </FieldEditedUsersDefaultWrapper>;
    }

    let startAdornment: React.ReactNode = undefined;

    // format: url / email — an action button in the prefix so the value can be opened right from
    // the input (globe → website, envelope → mail draft): herp-ui Tooltip + IconButton as a link,
    // disabled while the field is empty, the same combination the herp-ui gallery shows.
    const format = (field.options as { format?: string } | undefined)?.format;
    if (format === "url" || format === "email") {
        const href = fieldValue
            ? (format === "email" ? `mailto:${fieldValue}` : (/^https?:\/\//i.test(fieldValue) ? fieldValue : `https://${fieldValue}`))
            : undefined;
        startAdornment = <Tooltip title={format === "email" ? t("Write e-mail") : t("Open website")}>
            <IconButton
                size="small"
                tabIndex={-1}
                href={href ?? ""}
                disabled={!href}
                target={format === "url" ? "_blank" : undefined}
            >
                <Icon name={format === "email" ? "mail_outline" : "language"} size="md" />
            </IconButton>
        </Tooltip>;
    }

    if (prefix) {
        startAdornment = prefix;
    }

    // Under an external label the input has no label of its own at all: the row's `<label htmlFor>`
    // names it, a visually hidden second label would be announced twice.
    const label = externalLabel ? undefined : t(field.label);
    // Hidden by the widget configuration or by a form override (the filter forms' `label: undefined`).
    const labelVisible = !!label && !hideLabel && !textFieldOverrides.props.hideLabel;
    // A `strip` wrapper (compact) or a label row brings its own spacing.
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringDefault" />
        <TextField
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={hideLabel}
            size={compact ? "small" : undefined}
            required={!field.optional}
            disabled={disabled}
            error={errorShow && !!error}
            helperText={helperText || undefined}
            value={fieldValue}
            onValueChange={(next) => {
                onChange(next !== "" ? next : null, path);
            }}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { onBlur(e.target.value); }}
            onFocus={onFocus}
            startAdornment={startAdornment}
            endAdornment={<React.Fragment>
                {suffix}
                <FieldFocusingUsers focusing={focusingUsers} />
            </React.Fragment>}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

FieldStringDefault.hasDataInput = true;
// Can drop its own label for a left label row: the container decides.
FieldStringDefault.labelPlacement = 'inherit' as const;

export default FieldStringDefault;
