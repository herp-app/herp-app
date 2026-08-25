import type { IFieldEnumeration, IFieldMeasure, IFieldsInputWidgetProps, IFieldWidget, IMeasureValue, IValues } from 'herp-types';
import { InputAdornment, MenuItem, Select, TextField, Typography } from '@mui/material';
import { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { enumerationItemText } from '../../enumerationItemText';

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };

function FieldMeasureDefault(props: IFieldsInputWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, overrides } = props;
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

    const [amountText, setAmountText] = useState<string>(
        value?.amount === undefined || value?.amount === null ? "" : String(value.amount).replace(".", decimalSeparator),
    );
    const lastEmitted = useRef<IMeasureValue | null>(value ?? null);
    const unit = value?.unit ?? singleUnit ?? defaultUnit;

    const emit = (nextAmountText: string, nextUnit: string) => {
        const parsed = nextAmountText.trim() === "" ? null : Number(nextAmountText.replace(decimalSeparator, "."));
        const hasAmount = parsed !== null && !Number.isNaN(parsed);
        const next = !hasAmount && !nextUnit
            ? null
            : {
                ...(hasAmount ? { amount: parsed } : {}),
                ...(nextUnit ? { unit: nextUnit } : {}),
            } as IMeasureValue;
        lastEmitted.current = next;
        onChange(next, path);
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
     * the unit changes there.
     */
    const changeUnit = (nextUnit: string) => {
        const parsed = amountText.trim() === "" ? null : Number(amountText.replace(decimalSeparator, "."));
        const fromFactor = unit ? factorOf(unit) : undefined;
        const toFactor = nextUnit ? factorOf(nextUnit) : undefined;

        if (
            parsed !== null && !Number.isNaN(parsed)
            && unit && nextUnit && unit !== nextUnit
            && fromFactor !== undefined && toFactor !== undefined
        ) {
            // toPrecision kills binary-float noise (0.30000000000000004).
            const converted = parseFloat(((parsed * fromFactor) / toFactor).toPrecision(12));
            const nextText = String(converted).replace(".", decimalSeparator);
            setAmountText(nextText);
            emit(nextText, nextUnit);
            return;
        }

        emit(amountText, nextUnit);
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
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
            margin="normal"
            onChange={(e) => {
                setAmountText(e.target.value);
                emit(e.target.value, unit);
            }}
            onBlur={() => { props.onBlur(lastEmitted.current ?? undefined); }}
            onFocus={props.onFocus}
            InputProps={{ endAdornment: unitAdornment }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldMeasureDefault;
