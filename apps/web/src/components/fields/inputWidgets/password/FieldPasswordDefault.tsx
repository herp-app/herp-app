import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Button, Icon, IconButton, TextField } from "herp-ui";
import React, { useState } from 'react';
import { useFormConfiguration } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';

/**
 * @file Default input widget of a password field on herp-ui's TextField: the label above the box
 * (no MUI outline, designer 2026-11-20) and an eye button that shows or hides the typed text. While
 * editing a record the stored password is never sent, so the box stays read-only with dots and a
 * "Change" button in it until the person wants to set a new one.
 */

interface IFieldPasswordDefaultConfiguration extends IValues {

}

/** The outer spacing classes of the herp-ui field root, as in FieldStringDefault. */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

/** Stands in for a stored password, which the client never receives. */
const STORED_PLACEHOLDER = "••••••••";

function FieldPasswordDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldPasswordDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, overrides } = props;
    const formConfiguration = useFormConfiguration();
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const [inputOpen, setInputOpen] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const textFieldOverrides = getTextFieldOverrides(overrides, path);

    const { externalLabel, compact } = useFieldPresentation();
    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";
    const className = (labelVisible ? labelledMarginClassName : marginClassName)[margin];

    const editing = value !== undefined || !(formConfiguration && formConfiguration.mode === "edit") || inputOpen;

    if (!editing) {
        return <TextField
            id={getHid(field._hid)}
            className={className}
            label={label}
            hideLabel={hideLabel}
            size={compact ? "small" : undefined}
            required={!field.optional}
            error={errorShow && !!error}
            helperText={errorShow && error ? t(error) : undefined}
            value={STORED_PLACEHOLDER}
            readOnly
            disabled={disabled}
            endAdornment={<Button size="small" variant="text" disabled={disabled} onClick={() => setInputOpen(true)}>
                <T>Change</T>
            </Button>}
            {...textFieldOverrides.props}
        />;
    }

    const toggleLabel = showPassword ? t("Hide password") : t("Show password");

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldPasswordDefault" />
        <TextField
            id={getHid(field._hid)}
            className={className}
            label={label}
            hideLabel={hideLabel}
            size={compact ? "small" : undefined}
            required={!field.optional}
            disabled={disabled}
            error={errorShow && !!error}
            helperText={errorShow && error ? t(error) : field.description && !compact ? t(field.description) : undefined}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            autoFocus={inputOpen}
            value={fieldValue}
            onValueChange={(next) => { onChange(next !== "" ? next : null, path); }}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { onBlur(e.target.value); }}
            onFocus={onFocus}
            endAdornment={<React.Fragment>
                <IconButton
                    size="small"
                    aria-label={toggleLabel}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((show) => !show)}
                    // Keep the focus in the box while toggling.
                    onMouseDown={(event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault()}
                >
                    <Icon name={showPassword ? "visibility_off" : "visibility"} size="md" />
                </IconButton>
                <FieldFocusingUsers focusing={focusingUsers} />
            </React.Fragment>}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldPasswordDefault.labelPlacement = 'inherit' as const;

export default FieldPasswordDefault;
