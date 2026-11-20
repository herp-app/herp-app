import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { TextField } from 'herp-ui';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';

/**
 * @file Multiline input widget of a string field on herp-ui's TextField (`multiline`): the label
 * above the box like every kit field instead of MUI's outline with a legend (designer, 2026-11-20),
 * `minRows` visible lines (default 3; the box grows by dragging its corner). `autoResize` and
 * `maxRows` stay in the configuration but the kit field has no automatic growth yet.
 */

interface IFieldStringMultilineConfiguration extends IValues {
    minRows?: number;
    maxRows?: number;
    autoResize?: boolean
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

function FieldStringMultiline(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMultilineConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, widget, overrides, formConfiguration } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const rows = widget?.configuration?.minRows ? widget.configuration.minRows : 3;

    // A long text always keeps its label on top (no `labelPlacement` static): never a left label row.
    const { compact } = useFieldPresentation();
    const label = t(field.label);
    const hideLabel = textFieldOverrides.props.hideLabel;
    const labelVisible = !hideLabel;
    const margin = compact ? "none" : textFieldOverrides.margin ?? "normal";

    const helperText = errorShow && error ? t(error) : field.description && !compact ? t(field.description) : undefined;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringMultiline" />
        <TextField
            multiline
            rows={rows}
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={hideLabel}
            size={compact ? "small" : undefined}
            required={!field.optional}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            error={errorShow && !!error}
            helperText={helperText}
            value={fieldValue}
            onValueChange={(next) => { onChange(next !== "" ? next : null, path); }}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => { onBlur(e.target.value); }}
            onFocus={onFocus}
            startAdornment={field.options?.prefix}
            endAdornment={<React.Fragment>
                {field.options?.suffix}
                <FieldFocusingUsers focusing={focusingUsers} />
            </React.Fragment>}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringMultiline;
