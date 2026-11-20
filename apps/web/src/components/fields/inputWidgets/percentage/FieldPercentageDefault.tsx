import type { IFieldPercentage, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { TextField } from 'herp-ui';
import React, { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { evaluateNumberExpression, isPlainNumber } from '../number/numberExpression';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';

/**
 * @file Default input widget of a percentage field, on the herp-ui TextField: the user types percent
 * (19), the stored value is the fraction (0.19); plain numbers commit while typing, an arithmetic
 * expression ("10+2") resolves on blur or Enter. Honours the label placement (in a left label row
 * the container labels the input) and renders a compact input without the field description in a
 * `strip` wrapper (the `compact` presentation flag), like the number input.
 */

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

/** Fraction (stored) → percent (typed), trimmed of binary-float noise. */
function toPercentText(fraction: number, decimalSeparator: string): string {
    return String(parseFloat((fraction * 100).toPrecision(12))).replace(".", decimalSeparator);
}

/** Percent (typed) → fraction (stored), trimmed of binary-float noise. */
function toFraction(percent: number): number {
    return parseFloat((percent / 100).toPrecision(12));
}

function FieldPercentageDefault(props: IFieldsInputWidgetProps<number, IFieldPercentage, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ? t("decimalSeparator") : ".";

    // The user types PERCENT (19); the stored value is the FRACTION (0.19).
    // Local text so the user can type an arithmetic expression (e.g. "10+2").
    // Plain numbers commit live; expressions resolve on blur / Enter.
    const [percentText, setPercentText] = useState<string>(
        value === undefined || value === null ? "" : toPercentText(value, decimalSeparator),
    );
    const lastEmitted = useRef<number | null>(value ?? null);

    const emit = (percent: number | null) => {
        const next = percent === null ? null : toFraction(percent);
        lastEmitted.current = next;
        onChange(next, path);
    };

    /**
     * Leaving the field (or pressing Enter) resolves an expression and reflects
     * the result back into the input ("10+2" becomes "12"). Text that cannot be
     * evaluated stays visible so the user can fix it; the value is then null
     * rather than NaN.
     */
    const commit = (text: string) => {
        const percent = text.trim() === "" ? null : evaluateNumberExpression(text, decimalSeparator);
        if (percent !== null) setPercentText(toPercentText(toFraction(percent), decimalSeparator));
        emit(percent);
    };

    const handleChange = (raw: string) => {
        setPercentText(raw);
        if (raw.trim() === "") {
            emit(null);
        } else if (isPlainNumber(raw, decimalSeparator)) {
            // Commit plain numbers live (keeps live validation / autosave);
            // defer expressions like "10+" until blur so partial input is not committed.
            emit(evaluateNumberExpression(raw, decimalSeparator));
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
    };

    const invalid = !!(errorShow && error);
    const helperText = invalid && error ? t(error) : field.description && !compact ? t(field.description) : "";

    // Under an external label (left label row) the container's `<label htmlFor>` names the input.
    const label = externalLabel ? undefined : t(field.label);
    const labelVisible = !!label && !textFieldOverrides.props.hideLabel;
    // A `strip` wrapper (compact) or a label row brings its own spacing.
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={externalLabel}
            size={compact ? "small" : undefined}
            value={percentText}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            required={!field.optional}
            error={invalid}
            helperText={helperText || undefined}
            onValueChange={handleChange}
            onKeyDown={handleKeyDown}
            onBlur={(e) => {
                commit(e.target.value);
                props.onBlur(lastEmitted.current ?? undefined);
            }}
            onFocus={props.onFocus}
            endAdornment="%"
            inputMode="text"
            // Browsers compile `pattern` with the `v` flag: `(`, `)`, `/` and `-` must be escaped
            // inside a character class.
            pattern={'[\\-+*\\/\\(\\).,0-9 ]*'}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldPercentageDefault.labelPlacement = 'inherit' as const;

export default FieldPercentageDefault;
