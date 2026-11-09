import type { IFieldEnumeration, IFieldMeasure, IFieldsInputWidgetProps, IFieldWidget, IMeasureValue, IValues } from 'herp-types';
import { Icon, Menu, MenuItem, TextField } from 'herp-ui';
import React, { useRef, useState } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { enumerationItemText } from '../../enumerationItemText';
import { evaluateNumberExpression, isPlainNumber } from '../number/numberExpression';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import spacing from '../inputSpacing.module.css';
import styles from './FieldMeasureDefault.module.css';

/**
 * @file Default input widget of a measure field (amount + unit), on the herp-ui TextField: the unit
 * sits inside the box as its suffix, plain text when there is nothing to choose, else a small button
 * that opens a herp-ui Menu of the units. Switching the unit converts the amount; an arithmetic
 * expression resolves on blur or Enter. Honours the label placement (left label row, key-facts cell)
 * and renders compact without the field description in a key-facts cell.
 */

/** The class giving the TextField root its outer spacing; `none` needs none (the root has no margin). */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormal,
    dense: spacing.spacingDense,
    none: undefined,
};

/** The same spacing while the label shows: the label above the box takes the top space itself. */
const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormalLabelled,
    dense: spacing.spacingDenseLabelled,
    none: undefined,
};

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };

function FieldMeasureDefault(props: IFieldsInputWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, editedUsers, focusingUsers, overrides, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const path = props.path ? props.path : [];
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, fieldDesign } = useFieldPresentation();
    const compact = fieldDesign === 'fact';
    const [unitMenuAnchor, setUnitMenuAnchor] = useState<HTMLElement | null>(null);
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

    const handleChange = (raw: string) => {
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

    // The unit lives INSIDE the amount input as its suffix: plain text when there is nothing to
    // choose, otherwise a small button (out of the tab order, as before) opening a menu that lists
    // "Minute (min)"-style options.
    const unitAdornment = singleUnit || unitKeys.length === 0
        ? <span className={styles.unit}>{unit ? symbolOf(unit) : ""}</span>
        : <>
            <button
                type="button"
                className={styles.unitButton}
                tabIndex={-1}
                disabled={disabled}
                aria-haspopup="menu"
                aria-label={t("Unit")}
                onClick={(e) => setUnitMenuAnchor(e.currentTarget)}
            >
                {symbolOf(unit || defaultUnit)}
                <Icon name="arrow_drop_down" size="md" />
            </button>
            <Menu open={unitMenuAnchor !== null} anchorEl={unitMenuAnchor} onClose={() => setUnitMenuAnchor(null)} aria-label={t("Unit")} placement="bottom-end">
                {unitKeys.map((key) => (
                    <MenuItem key={key} selected={key === unit} onClick={() => { changeUnit(key); }}>
                        {unitField ? enumerationItemText(unitField, key, t) : key}
                    </MenuItem>
                ))}
            </Menu>
        </>;

    const invalid = !!(errorShow && error);
    const helperText = invalid && error ? t(error) : field.description && !compact ? t(field.description) : "";
    // Under an external label (left label row, key-facts cell) the container's `<label htmlFor>` names the input.
    const label = externalLabel ? undefined : t(field.label);
    const labelVisible = !!label && !textFieldOverrides.props.hideLabel;
    // A key-facts cell or a label row brings its own spacing.
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={externalLabel}
            size={compact ? "small" : undefined}
            value={amountText}
            disabled={disabled}
            required={!field.optional}
            error={invalid}
            helperText={helperText || undefined}
            onValueChange={handleChange}
            onKeyDown={handleKeyDown}
            onBlur={(e: React.FocusEvent<HTMLInputElement>) => {
                commit(e.target.value);
                props.onBlur(lastEmitted.current ?? undefined);
            }}
            onFocus={props.onFocus}
            inputMode="text"
            // Browsers compile `pattern` with the `v` flag: `(`, `)`, `/` and `-` must be escaped
            // inside a character class.
            pattern={'[\\-+*\\/\\(\\).,0-9 ]*'}
            endAdornment={<React.Fragment>
                {unitAdornment}
                <FieldFocusingUsers focusing={focusingUsers} />
            </React.Fragment>}
            {...textFieldOverrides.props}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row or a key-facts cell: the container decides.
FieldMeasureDefault.labelPlacement = 'inherit' as const;

export default FieldMeasureDefault;
