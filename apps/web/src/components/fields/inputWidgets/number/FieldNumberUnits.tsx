import { TextField, InputAdornment, Select, MenuItem, SelectChangeEvent } from '@mui/material';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAppDispatch, useAppState } from '../../../../app/AppContext';
import { IValues } from '../../../../app/IApp';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { t } from '../../../translation/Translation';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldNumber } from '../../types/IFieldNumber';
import { evaluate } from 'mathjs';
import { getOverrides } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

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
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, widget, overrides } = props;
    const decimalSeparator = t("decimalSeparator") !== "decimalSeparator" ?  t("decimalSeparator") : ".";
    const defaultDecimalPlaces = 4;
    const [fieldValue, setFieldValue] = useState<string>((value === null || value === undefined) ? "" : value.toString().replace(".", decimalSeparator));
    const lastChangedValue = useRef<number | null>(!(value === null || value === undefined) ? value : null);
    const valueChanged = useRef<number | null>(!(value === null || value === undefined) ? value : null); // helps to detect real value changes from outside
    const path = props.path ? props.path : [];
    const {widgets} = useAppState();
    const appDispatch = useAppDispatch();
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
        if (widgets && widgets[widget._hid.toString()] && widgets[widget._hid.toString()] !== selectedUnit) {
            setSelectedUnit(widgets[widget._hid.toString()] as Unit);
        }
    }, [widgets, setSelectedUnit, selectedUnit, widget._hid]);
    

    const changeUnit = (e: SelectChangeEvent) => {
        const unit = units.find(item => item.label === e.target.value);
        if (unit && unit !== selectedUnit) {
            appDispatch({
                type: "APP_SET_WIDGET",
                key: widget._hid.toString(),
                value: unit,
            });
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

        const inputNumber = Number(inputValue.replace(decimalSeparator, "."));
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
        }
        const inputNumber = Number(inputValue.replace(decimalSeparator, "."));
        if(!isNaN(inputNumber)) {
            const translatedValue = evaluate(selectedUnit.toDefault, {x: inputNumber});
            lastChangedValue.current = translatedValue;
            props.onBlur(translatedValue !== undefined ? translatedValue : null);
        }
    }

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (widget?.configuration.default) {
        adornments.endAdornment = <InputAdornment position="end">
            <Select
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
            id={field._hid.toString()}
            label={t(field.label)}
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
                pattern: '[-+]?[0-9]*[.,]?[0-9]+'
            }}
            {...overrideProps ? overrideProps : {}}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldNumberUnits;