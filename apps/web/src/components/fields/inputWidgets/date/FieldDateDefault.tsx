import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { TextFieldProps } from '@mui/material';
import { DesktopDatePicker } from '@mui/x-date-pickers';
import '@mui/lab';
import { TextField, InputAdornment } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { isValidDate, sameDate } from '../dateOnly/FieldDateOnlyDefault';
import { isCompleteInput, useDateInputFormat } from '../../../../utils/dateFormats';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a date field: a date-time picker.
 */

interface IFieldDateDefaultConfiguration extends IValues {

}

/** Stored value (Date, ISO string or empty) → picker value. */
function toDateValue(value: Date | string | null | undefined): Date | null {
    if (value === null || value === undefined || value === "") return null;
    return value instanceof Date ? value : new Date(value);
}

function FieldDateDefault(props: IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IFieldDateDefaultConfiguration>>) {
    const t = useT();
    const { inputFormat, mask } = useDateInputFormat();
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    // Stable reference per stored value: a new Date object on every render
    // makes the picker's sync effect overwrite what is being typed.
    const storedDate = useMemo(() => toDateValue(value), [value]);
    // What the picker shows; diverges from storedDate while typing.
    const [draft, setDraft] = useState<Date | null>(storedDate);

    useEffect(() => {
        setDraft(prev => sameDate(prev, storedDate) ? prev : storedDate);
    }, [storedDate]);

    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const commit = useCallback((date: Date | null) => {
        let next = date;
        if (next !== null && formConfiguration.mode === "search") {
            next = new Date(next);
            next.setHours(0, 0, 0, 0);
        }
        if (!sameDate(next, storedDate)) {
            onChange(next, path);
        }
        return next;
    }, [formConfiguration.mode, onChange, path, storedDate]);

    const onChangeHandler = (date: Date | null, keyboardInputValue?: string) => {
        setDraft(date);
        if (date === null) {
            // A real clear must reach the form instead of being ignored.
            commit(null);
            return;
        }
        if (isValidDate(date) && isCompleteInput(keyboardInputValue, mask)) {
            commit(date);
        }
    };

    const onBlurHandler = (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (isValidDate(draft) && isCompleteInput(event.target.value, mask)) {
            onBlur(commit(draft));
            return;
        }
        // A half-typed date ("07.03.202" parses as year 202) cannot be
        // stored: fall back to the stored value.
        setDraft(storedDate);
        onBlur(value);
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DesktopDatePicker<Date, Date>
            renderInput={(params: TextFieldProps) =>
                <TextField {...params}
                    id={getHid(field._hid)}
                    required={field.optional ? false : true}
                    error={errorShow && error ? true : false}
                    helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                    margin="normal"
                    style={{width: "100%"}}
                    onBlur={onBlurHandler}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
            }
            label={overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            onChange={onChangeHandler}
            inputFormat={inputFormat}
            mask={mask}
            value={draft}
            InputProps={{
                ...adornments,
                endAdornment: (
                    <React.Fragment>
                        {adornments.endAdornment}
                        <InputAdornment position="end">
                            <FieldFocusingUsers focusing={focusingUsers} />
                        </InputAdornment>
                    </React.Fragment>
                )
            }}
            disabled={isFieldInputDisabled(field, formConfiguration)}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldDateDefault;
