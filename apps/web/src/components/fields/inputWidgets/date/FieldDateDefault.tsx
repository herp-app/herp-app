import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useMemo, useRef } from "react";
import { toInstant, toLocal, type LocalDateTime } from "herp-times";
import FieldEditedUsersDefaultWrapper from "../../../forms/fieldsLayer/FieldEditedUsersDefault";
import { isFieldInputDisabled } from "../../FieldUtils";
import DateFieldInput from "../dateOnly/DateFieldInput";
import { isValidDate, sameDate } from "../dateOnly/FieldDateOnlyDefault";
import { useDisplayTimeZone } from "../../../../utils/displayTimeZone";

/**
 * @file Default input widget of a date field: the herp-ui DatePicker (DateFieldInput) for its day.
 * The field stores a moment. The picker shows the day of that moment in the display zone, never in
 * the zone of the browser. A picked day keeps the stored time of day in the display zone. A new
 * value, and every value in a search form, starts at 00:00 in the display zone.
 */

interface IFieldDateDefaultConfiguration extends IValues {

}

/** Stored value (Date, ISO string or empty) → Date; null when unset. */
function toDateValue(value: Date | string | null | undefined): Date | null {
    if (value === null || value === undefined || value === "") return null;
    return value instanceof Date ? value : new Date(value);
}

/** The local time of a stored moment in the zone, or null when it is unset or not a valid moment. */
function localOf(date: Date | null, zone: string): LocalDateTime | null {
    if (!isValidDate(date)) return null;
    try {
        return toLocal(date, zone);
    } catch {
        // A moment outside the years 1 to 9999 has no day in the picker.
        return null;
    }
}

/**
 * The picked day ("YYYY-MM-DD") as a moment in the zone. With a kept local time it keeps that time
 * of day and the milliseconds, else it starts at 00:00.
 */
function toMoment(day: string, zone: string, kept: { local: LocalDateTime; milliseconds: number } | null): Date {
    if (!kept) return toInstant(`${day}T00:00`, zone);
    // The local time is "YYYY-MM-DDTHH:mm" with optional ":ss", so the time part starts at index 10.
    const moment = toInstant(`${day}${kept.local.slice(10)}`, zone);
    // toLocal drops the milliseconds. They are the same in every zone, so add them back.
    return new Date(moment.getTime() + kept.milliseconds);
}

function FieldDateDefault(props: IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IFieldDateDefaultConfiguration>>) {
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration } = props;
    const path = props.path ? props.path : [];
    const zone = useDisplayTimeZone();
    const storedDate = useMemo(() => toDateValue(value), [value]);
    const storedLocal = useMemo(() => localOf(storedDate, zone), [storedDate, zone]);
    const day = storedLocal ? storedLocal.slice(0, 10) : null;
    // The date last handed to the form: onBlur may run before the new value comes back as a prop.
    const latest = useRef<Date | null>(storedDate);
    latest.current = storedDate;

    const toDate = (next: string): Date => {
        // A search form always looks from the start of the day.
        const keep = storedDate && storedLocal && formConfiguration.mode !== "search";
        // The same day keeps the stored moment. Built again, a time in the repeated hour of the
        // change to winter time could move by one hour.
        if (keep && next === day) return storedDate;
        return toMoment(next, zone, keep ? { local: storedLocal, milliseconds: storedDate.getUTCMilliseconds() } : null);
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
FieldDateDefault.labelPlacement = "inherit" as const;

export default FieldDateDefault;
