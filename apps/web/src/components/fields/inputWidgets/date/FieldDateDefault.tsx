import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { useMemo, useRef } from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { isFieldInputDisabled } from '../../FieldUtils';
import DateFieldInput from '../dateOnly/DateFieldInput';
import { isValidDate, sameDate, toDateOnly, toLocalDate } from '../dateOnly/FieldDateOnlyDefault';

/**
 * @file Default input widget of a date field: the herp-ui DatePicker (DateFieldInput) for its day.
 * The field stores a Date; the picker works on the local day, so a picked day is that day at the
 * stored time of day (00:00 for a new value and always in search forms, as before).
 */

interface IFieldDateDefaultConfiguration extends IValues {

}

/** Stored value (Date, ISO string or empty) → Date; null when unset. */
function toDateValue(value: Date | string | null | undefined): Date | null {
    if (value === null || value === undefined || value === "") return null;
    return value instanceof Date ? value : new Date(value);
}

function FieldDateDefault(props: IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IFieldDateDefaultConfiguration>>) {
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const storedDate = useMemo(() => toDateValue(value), [value]);
    const day = isValidDate(storedDate) ? toDateOnly(storedDate) : null;
    // The date last handed to the form: onBlur may run before the new value comes back as a prop.
    const latest = useRef<Date | null>(storedDate);
    latest.current = storedDate;

    const toDate = (next: string): Date | null => {
        const date = toLocalDate(next);
        if (date && storedDate && isValidDate(storedDate) && formConfiguration.mode !== "search") {
            date.setHours(storedDate.getHours(), storedDate.getMinutes(), storedDate.getSeconds(), storedDate.getMilliseconds());
        }
        return date;
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DateFieldInput
            field={field}
            value={day}
            onValueChange={(next) => {
                const date = next === null ? null : toDate(next);
                if (!sameDate(date, latest.current)) {
                    latest.current = date;
                    onChange(date, path);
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
FieldDateDefault.labelPlacement = 'inherit' as const;

export default FieldDateDefault;
