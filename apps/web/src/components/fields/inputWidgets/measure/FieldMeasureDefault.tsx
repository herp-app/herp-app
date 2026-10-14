import type { IFieldEnumeration, IFieldMeasure, IFieldsInputWidgetProps, IFieldWidget, IMeasureValue, IValues } from 'herp-types';
import { InputAdornment, MenuItem, Select, TextField, Typography } from '@mui/material';
import React, { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { enumerationItemText } from '../../enumerationItemText';
import { evaluateNumberExpression, isPlainNumber } from '../number/numberExpression';

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };

function FieldMeasureDefault(props: IFieldsInputWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, overrides, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ? t("decimalSeparator") : ".";

    const unitField = field.fields?.unit;
    const unitKeys = Object.keys(unitField?.items ?? {});
    const singleUnit = unitKeys.length === 1 ? unitKeys[0] : undefined;

    // A unit is ALWAYS preselected — an empty unit slot would hide which unit
    // the field expects. Default: the field's default value's unit, then the
    // storage unit, then the first offered unit.
    const defaultUnit = field.defaultValue?.unit && unitKeys.includes(field.defaultValue.unit)
        ? field.defaultValue.unit
        : (field.options?.normalizeTo && unitKeys.includes(field.options.normalizeTo)
            ? field.options.normalizeTo
            : unitKeys[0] ?? "");

    const toText = (amount: number | null | undefined): string =>
        amount === undefined || amount === null ? "" : String(amount).replace(".", decimalSeparator);

    // Local text so the user can type an arithmetic expression (e.g. "10+2").
    // Plain numbers commit live; expressions resolve on blur / Enter.
    const [amountText, setAmountText] = useState<string>(toText(value?.amount));
    const lastEmitted = useRef<IMeasureValue | null>(value ?? null);
    const unit = value?.unit ?? singleUnit ?? defaultUnit;

    const emit = (nextAmount: number | null, nextUnit: string) => {
        const hasAmount = nextAmount !== null;
        const next = !hasAmount && !nextUnit
            ? null
            : {
                ...(hasAmount ? { amount: nextAmount } : {}),
                ...(nextUnit ? { unit: nextUnit } : {}),
            } as IMeasureValue;
        lastEmitted.current = next;
        onChange(next, path);
    };

    /**
     * Resolve the typed text (plain number or expression) to a number. Null
     * means empty or not (yet) evaluable — e.g. mid-typing "10+".
     */
    const parseAmount = (text: string): number | null =>
        text.trim() === "" ? null : evaluateNumberExpression(text, decimalSeparator);

    /**
     * Leaving the field (or pressing Enter) resolves an expression and reflects
     * the result back into the input ("10+2" becomes "12"). Text that cannot be
     * evaluated stays visible so the user can fix it; the value then carries
     * no amount rather than NaN.
     */
    const commit = (text: string) => {
        const amount = parseAmount(text);
        if (amount !== null) setAmountText(toText(amount));
        emit(amount, unit);
    };

    /** What the closed suffix shows: the unit's symbol, falling back to its key. */
    const symbolOf = (key: string): string => {
        const symbol = unitField?.itemsMeta?.[key]?.symbol;
        return typeof symbol === "string" ? symbol : key;
    };

    /** Conversion factor to the dimension's base unit, from the list item. */
    const factorOf = (key: string): number | undefined => {
        const factor = unitField?.itemsMeta?.[key]?.factor;
        return typeof factor === "number" ? factor : undefined;
    };

    /**
     * Switching the unit CONVERTS the amount (1 h → 60 min) so the value's
     * meaning never changes silently — critical in collaborative forms, where
     * a bare relabel (1 h → 1 min) would corrupt values without anyone
     * noticing. Someone who really wants 1 min has to type it. Units without
     * a factor (currencies, custom units) have no defined conversion, so only
     * the unit changes there. A pending expression is evaluated first so the
     * conversion works on the resolved amount.
     */
    const changeUnit = (nextUnit: string) => {
        const amount = parseAmount(amountText);
        const fromFactor = unit ? factorOf(unit) : undefined;
        const toFactor = nextUnit ? factorOf(nextUnit) : undefined;

        if (
            amount !== null
            && unit && nextUnit && unit !== nextUnit
            && fromFactor !== undefined && toFactor !== undefined
        ) {
            // toPrecision kills binary-float noise (0.30000000000000004).
            const converted = parseFloat(((amount * fromFactor) / toFactor).toPrecision(12));
            setAmountText(toText(converted));
            emit(converted, nextUnit);
            return;
        }

        if (amount !== null) setAmountText(toText(amount));
        emit(amount, nextUnit);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        setAmountText(raw);
        if (raw.trim() === "") {
            emit(null, unit);
        } else if (isPlainNumber(raw, decimalSeparator)) {
            // Commit plain numbers live (keeps live validation / autosave);
            // defer expressions like "10+" until blur so partial input is not committed.
            emit(evaluateNumberExpression(raw, decimalSeparator), unit);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
    };

    // The unit lives INSIDE the amount input as its suffix: plain text when
    // there is nothing to choose, otherwise a naked select (no fieldset, no
    // label) that opens on click and lists "Minute (min)"-style options.
    const unitAdornment = (
        <InputAdornment position="end">
            {singleUnit || unitKeys.length === 0 ? (
                <Typography component="span" sx={{ color: "text.secondary" }}>{unit ? symbolOf(unit) : ""}</Typography>
            ) : (
                <Select
                    variant="standard"
                    disabled={disabled}
                    disableUnderline
                    displayEmpty
                    inputProps={{ tabIndex: -1 }}
                    value={unit}
                    onChange={(e) => { changeUnit(e.target.value); }}
                    renderValue={(key) => (
                        <Typography component="span" sx={{ color: "text.secondary" }}>
                            {symbolOf((key as string) || defaultUnit)}
                        </Typography>
                    )}
                    sx={{ "&::before, &::after": { display: "none" } }}
                >
                    {unitKeys.map((key) => (
                        <MenuItem key={key} value={key}>
                            {unitField ? enumerationItemText(unitField, key, t) : key}
                        </MenuItem>
                    ))}
                </Select>
            )}
        </InputAdornment>
    );

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            fullWidth
            label={t(field.label)}
            value={amountText}
            disabled={disabled}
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
            InputProps={{ endAdornment: unitAdornment }}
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

export default FieldMeasureDefault;
