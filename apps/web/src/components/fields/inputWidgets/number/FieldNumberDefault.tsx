import type { IFieldNumber, IFieldsInputWidgetProps } from 'herp-types';
import { TextField } from 'herp-ui';
import React, { useEffect, useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { evaluateNumberExpression, isPlainNumber } from './numberExpression';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a number field, on the herp-ui TextField: plain numbers commit while
 * typing, an arithmetic expression ("10*2") resolves on blur. Honours the label placement (in a left
 * label row the container labels the input) and renders a compact input without
 * the field description in a `strip` wrapper (the `compact` presentation flag).
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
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

function FieldNumberDefault(props: IFieldsInputWidgetProps<number, IFieldNumber>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ? t("decimalSeparator") : ".";
    const path = props.path ? props.path : [];
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();

    // Local text so the user can type an arithmetic expression (e.g. "10*2").
    // Plain numbers commit live; expressions resolve on blur. Kept in sync when
    // the value changes from outside.
    const toText = (v: number | null | undefined) =>
        (v === null || v === undefined) ? "" : v.toString().replace(".", decimalSeparator);
    const [text, setText] = useState<string>(toText(value));
    const lastCommitted = useRef<number | null>((value === null || value === undefined) ? null : value);

    useEffect(() => {
        if (value === lastCommitted.current) return;
        lastCommitted.current = (value === null || value === undefined) ? null : value;
        setText(toText(value));
    }, [value, decimalSeparator]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleChange = (raw: string) => {
        setText(raw);
        if (raw.trim() === "") {
            lastCommitted.current = null;
            onChange(null, path);
        } else if (isPlainNumber(raw, decimalSeparator)) {
            // Commit plain numbers live (keeps live validation / autosave);
            // defer expressions like "10*" until blur so partial input is not committed.
            const result = evaluateNumberExpression(raw, decimalSeparator);
            lastCommitted.current = result;
            onChange(result, path);
        }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        const result = evaluateNumberExpression(e.target.value, decimalSeparator);
        lastCommitted.current = result;
        // Reflect the resolved number back into the input (so "10*2" becomes "20").
        setText(toText(result));
        onChange(result, path);
        props.onBlur(result);
    };

    const { prefix, suffix } = useFieldAffixes(field);
    const invalid = !!(errorShow && error);
    const helperText = invalid && error
        ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999})
        : field.description && !compact ? t(field.description) : "";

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
            disabled={isFieldInputDisabled(field, formConfiguration)}
            required={!field.optional}
            error={invalid}
            helperText={helperText || undefined}
            value={text}
            onValueChange={handleChange}
            onBlur={handleBlur}
            onFocus={onFocus}
            inputMode="text"
            // Browsers compile `pattern` with the `v` flag: `(`, `)`, `/` and `-` must be escaped
            // inside a character class.
            pattern={'[\\-+*\\/\\(\\).,0-9 ]*'}
            startAdornment={prefix}
            endAdornment={<React.Fragment>
                {suffix}
                <FieldFocusingUsers focusing={focusingUsers} />
            </React.Fragment>}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldNumberDefault.labelPlacement = 'inherit' as const;

export default FieldNumberDefault;
