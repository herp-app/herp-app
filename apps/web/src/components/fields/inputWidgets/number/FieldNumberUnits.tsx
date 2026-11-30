import type { IFieldNumber, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { SelectChangeEvent } from '@mui/material';
import { TextField, InputAdornment, Select, MenuItem } from '@mui/material';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { widgetsAtom, setWidgetAtom } from '../../../../app/AppContext';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { evaluate } from 'mathjs';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { evaluateNumberExpression } from './numberExpression';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { getHid } from '../../../../utils/helper';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Input widget of a number field with a unit selector; arithmetic input is resolved on commit.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

export type Unit = {
    label: string;
    fromDefault: string;
    toDefault: string;
    decimalPlaces?: number;
}

interface IFieldNumberUnitsConfiguration extends IValues {
    default: string;
    units: Array<Unit>
}

function FieldNumberUnits(props: IFieldsInputWidgetProps<number, IFieldNumber, IFieldWidget<IFieldNumberUnitsConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, widget, overrides, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ?  t("decimalSeparator") : ".";
    const defaultDecimalPlaces = 4;
    const [fieldValue, setFieldValue] = useState<string>((value === null || value === undefined) ? "" : value.toString().replace(".", decimalSeparator));
    const lastChangedValue = useRef<number | null>(!(value === null || value === undefined) ? value : null);
    const valueChanged = useRef<number | null>(!(value === null || value === undefined) ? value : null); // helps to detect real value changes from outside
    const path = props.path ? props.path : [];
    const widgets = useAtomValue(widgetsAtom);
    const setWidget = useSetAtom(setWidgetAtom);
    const overrideProps = getOverrides("TextField", overrides, path);


    // Generate units for the ui
    const units: Array<Unit> = useMemo(() => {
        if (!widget?.configuration ) {
            return [];
        }

        let output: Array<Unit> = [
            {
                label: widget.configuration.default,
                fromDefault: "x",
                toDefault: "x",
            }
        ];

        widget.configuration.units.forEach(unit => output.push(unit));

        return output;
    }, [widget?.configuration]);

    const [selectedUnit, setSelectedUnit] = useState<Unit>(units[0]);
    const lastChangedUnit = useRef<Unit>(units[0]);

    useEffect(() => {
        if (widgets && widgets[getHid(widget._hid)] && widgets[getHid(widget._hid)] !== selectedUnit) {
            setSelectedUnit(widgets[getHid(widget._hid)] as Unit);
        }
    }, [widgets, setSelectedUnit, selectedUnit, widget._hid]);
    

    const changeUnit = (e: SelectChangeEvent) => {
        const unit = units.find(item => item.label === e.target.value);
        if (unit && unit !== selectedUnit) {
            setWidget({ key: getHid(widget._hid), value: unit });
        }
    }


    // Change fieldValue when value is changed from outside
    useEffect(() => {
        if (valueChanged.current === value) return;
        valueChanged.current = value;

        if (value === lastChangedValue.current) return;

        const decimalPlaces = selectedUnit.decimalPlaces ? selectedUnit.decimalPlaces : defaultDecimalPlaces;
        let newValue = value ? Math.round(evaluate(selectedUnit.fromDefault, {x: value}) * Math.pow(10, decimalPlaces)) / Math.pow(10, decimalPlaces) : null;
        setFieldValue(!(newValue === null || newValue === undefined) ? newValue.toString().replace(".", decimalSeparator) : "");
    }, [value, selectedUnit, decimalSeparator, fieldValue]);


    // Change fieldValue when unit is changed
    useEffect(() => {
        if (lastChangedUnit.current === selectedUnit) {
            return;
        }
        const decimalPlaces = selectedUnit.decimalPlaces ? selectedUnit.decimalPlaces : defaultDecimalPlaces;
        const val = lastChangedValue.current;
        let newValue = !(val === null || val === undefined) ? Math.round(evaluate(selectedUnit.fromDefault, {x: val}) * Math.pow(10, decimalPlaces)) / Math.pow(10, decimalPlaces) : null;
        setFieldValue(oldVal => {
            if ((newValue === null || newValue === undefined)) return "";
            if (oldVal !== newValue.toString()) return newValue.toString();
            return oldVal;
        })
        setFieldValue(!(newValue === null || newValue === undefined) ? newValue.toString().replace(".", decimalSeparator) : "");
        lastChangedUnit.current = selectedUnit;
    }, [selectedUnit, decimalSeparator, fieldValue]);


    const onValueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const inputValue = e.target.value;
        setFieldValue(inputValue.toString());
        
        if (inputValue === "") {
            lastChangedValue.current = null;
            onChange(null, path);
            return;
        }

        // Resolve arithmetic expressions (e.g. "10*2"); null means the input is
        // incomplete (mid-typing "10*"), so defer committing until blur.
        const inputNumber = evaluateNumberExpression(inputValue, decimalSeparator);
        if (inputNumber === null) return;
        const translatedValue = evaluate(selectedUnit.toDefault, {x: inputNumber});
        const onChangeValue = translatedValue !== undefined ? translatedValue : null;
        lastChangedValue.current = onChangeValue;
        onChange(onChangeValue, path);

    }

    const onBlurChange = (e: React.FocusEvent<HTMLInputElement>) => {
        const inputValue = e.target.value;
        if (!inputValue) {
            props.onBlur(null, path);
            lastChangedValue.current = null;
            return;
        }
        const inputNumber = evaluateNumberExpression(inputValue, decimalSeparator);
        if (inputNumber !== null) {
            // Reflect the resolved number in the input (e.g. "10*2" -> "20").
            setFieldValue(inputNumber.toString().replace(".", decimalSeparator));
            const translatedValue = evaluate(selectedUnit.toDefault, {x: inputNumber});
            lastChangedValue.current = translatedValue;
            props.onBlur(translatedValue !== undefined ? translatedValue : null);
        }
    }

    const { prefix } = useFieldAffixes(field);
    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (widget?.configuration?.default) {
        adornments.endAdornment = <InputAdornment position="end">
            <Select
                disabled={disabled}
                value={selectedUnit.label}
                label="Age"
                onChange={changeUnit}
                variant="standard"
                inputProps={{
                    tabIndex: -1,
                }}
            >
                {units.map(unit => <MenuItem key={unit.label} value={unit.label}>{unit.label}</MenuItem>)}
            </Select>
        </InputAdornment>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={getHid(field._hid)}
            label={t(field.label)}
            disabled={disabled}
            required={field.optional ? false : true}
            error={errorShow && error ? true : false}
            helperText={errorShow && error ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : field.description}
            margin="normal"
            style={{width: "100%"}}
            onChange={onValueChange} 
            onBlur={onBlurChange}
            onFocus={onFocus}
            value={fieldValue}
            InputProps={{
                ...adornments,
                endAdornment: (
                    <React.Fragment>
                        {adornments.endAdornment}
                        
                        <InputAdornment position="end">
                            <FieldFocusingUsers focusing={focusingUsers} />
                        </InputAdornment>
                    </React.Fragment>
                ),
            }}
            inputProps={{
                inputMode: 'numeric', 
                pattern: '[-+]?[0-9]*(?:[,.])?[0-9]+'
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldNumberUnits;