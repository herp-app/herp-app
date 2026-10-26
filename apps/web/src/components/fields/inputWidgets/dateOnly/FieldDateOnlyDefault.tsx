import type { IFieldDateOnly, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { TextFieldProps } from '@mui/material';
import { DesktopDatePicker } from '@mui/x-date-pickers';
import { TextField, InputAdornment } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { isCompleteInput, useDateInputFormat } from '../../../../utils/dateFormats';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a date-only field: a date picker storing `YYYY-MM-DD`.
 */

/** "YYYY-MM-DD" → local Date (picker value); null when unset/invalid. */
export function toLocalDate(value: string | null | undefined): Date | null {
    if (!value) return null;
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return null;
    const date = new Date(year, month - 1, day);
    // The Date constructor maps years 0-99 to 1900-1999; keep the stored year.
    date.setFullYear(year);
    return date;
}

/** Local Date → "YYYY-MM-DD" — from LOCAL parts, never via UTC/ISO. */
export function toDateOnly(date: Date): string {
    const pad = (n: number, length = 2) => String(n).padStart(length, '0');
    return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const isValidDate = (date: Date | null): date is Date => date !== null && !isNaN(date.getTime());

/** Same instant or both null; an invalid date never equals anything. */
export const sameDate = (a: Date | null, b: Date | null): boolean =>
    a === null || b === null ? a === b : isValidDate(a) && isValidDate(b) && a.getTime() === b.getTime();

function FieldDateOnlyDefault(props: IFieldsInputWidgetProps<string, IFieldDateOnly, IFieldWidget<IValues>>) {
    const t = useT();
    const { inputFormat, mask } = useDateInputFormat();
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    // Stable reference per stored value: a new Date object on every render
    // makes the picker's sync effect overwrite what is being typed.
    const storedDate = useMemo(() => toLocalDate(value), [value]);
    // What the picker shows; diverges from storedDate while typing.
    const [draft, setDraft] = useState<Date | null>(storedDate);

    useEffect(() => {
        setDraft(prev => sameDate(prev, storedDate) ? prev : storedDate);
    }, [storedDate]);

    const commit = useCallback((date: Date | null) => {
        const next = date === null ? null : toDateOnly(date);
        if (next !== (value ?? null)) {
            onChange(next, path);
        }
        return next;
    }, [onChange, path, value]);

    const onChangeHandler = (date: Date | null, keyboardInputValue?: string) => {
        setDraft(date);
        if (date === null) {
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
                    style={{ width: "100%" }}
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
                endAdornment: (
                    <InputAdornment position="end">
                        <FieldFocusingUsers focusing={focusingUsers} />
                    </InputAdornment>
                )
            }}
            disabled={isFieldInputDisabled(field, formConfiguration)}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldDateOnlyDefault;
