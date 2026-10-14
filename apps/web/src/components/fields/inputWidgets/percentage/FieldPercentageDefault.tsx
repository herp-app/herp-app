import type { IFieldPercentage, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment, TextField } from '@mui/material';
import React, { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { evaluateNumberExpression, isPlainNumber } from '../number/numberExpression';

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
    const overrideProps = getOverrides("TextField", overrides, path);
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

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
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

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            fullWidth
            label={t(field.label)}
            value={percentText}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onBlur={(e) => {
                commit(e.target.value);
                props.onBlur(lastEmitted.current ?? undefined);
            }}
            onFocus={props.onFocus}
            InputProps={{ endAdornment: <InputAdornment position="end">%</InputAdornment> }}
            inputProps={{
                inputMode: 'text',
                // Browsers compile `pattern` with the `v` flag: `(`, `)`, `/`
                // and `-` must be escaped inside a character class.
                pattern: '[\\-+*\\/\\(\\).,0-9 ]*',
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldPercentageDefault;
