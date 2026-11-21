import type { IFieldDateOnly, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { useRef } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { isFieldInputDisabled } from '../../FieldUtils';
import DateFieldInput from './DateFieldInput';

/**
 * @file Default input widget of a date-only field: the herp-ui DatePicker (DateFieldInput) storing
 * `YYYY-MM-DD`. The picker hands over only complete days, so a half-typed date never reaches the
 * form and leaving the field half typed shows the stored day again.
 */

/** "YYYY-MM-DD" → local Date; null when unset/invalid. */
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
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const stored = value ? value : null;
    // The day last handed to the form: onBlur may run before the new value comes back as a prop.
    const latest = useRef<string | null>(stored);
    latest.current = stored;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DateFieldInput
            field={field}
            value={stored}
            onValueChange={(next) => {
                if (next !== latest.current) {
                    latest.current = next;
                    onChange(next, path);
                }
            }}
            onFocus={onFocus}
            onBlur={() => onBlur(latest.current)}
            error={error}
            errorShow={errorShow}
            disabled={isFieldInputDisabled(field, formConfiguration)}
            focusingUsers={focusingUsers}
            overrides={overrides}
            path={path}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldDateOnlyDefault.labelPlacement = 'inherit' as const;

export default FieldDateOnlyDefault;
