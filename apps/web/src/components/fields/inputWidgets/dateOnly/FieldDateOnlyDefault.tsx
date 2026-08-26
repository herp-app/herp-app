import type { IFieldDateOnly, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { TextFieldProps } from '@mui/material';
import { DesktopDatePicker } from '@mui/x-date-pickers';
import { TextField, InputAdornment } from '@mui/material';
import React from 'react';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

/** "YYYY-MM-DD" → local Date (picker value); null when unset/invalid. */
function toLocalDate(value: string | null | undefined): Date | null {
    if (!value) return null;
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return null;
    return new Date(year, month - 1, day);
}

/** Local Date → "YYYY-MM-DD" — from LOCAL parts, never via UTC/ISO. */
function toDateOnly(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function FieldDateOnlyDefault(props: IFieldsInputWidgetProps<string, IFieldDateOnly, IFieldWidget<IValues>>) {
    const t = useT();
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const overrideProps = getOverrides("TextField", overrides, path);

    const onChangeHandler = (date: unknown) => {
        if (date === null) {
            onChange(null, path);
            return;
        }
        if (date instanceof Date && !isNaN(date.getTime())) {
            const next = toDateOnly(date);
            onChange(next, path);
            props.onBlur(next);
        }
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DesktopDatePicker
            renderInput={(params: TextFieldProps) =>
                <TextField {...params}
                    id={field._hid.toString()}
                    required={field.optional ? false : true}
                    error={errorShow && error ? true : false}
                    helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
                    margin="normal"
                    style={{ width: "100%" }}
                    onBlur={() => { props.onBlur(value); }}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
            }
            label={overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            onChange={onChangeHandler}
            inputFormat="dd.MM.yyyy"
            mask='__.__.____'
            value={toLocalDate(value)}
            InputProps={{
                endAdornment: (
                    <InputAdornment position="end">
                        <FieldFocusingUsers focusing={focusingUsers} />
                    </InputAdornment>
                )
            }}
            disabled={(field.protected || !!field.options?.disabled) && formConfiguration.mode !== "search"}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldDateOnlyDefault;
