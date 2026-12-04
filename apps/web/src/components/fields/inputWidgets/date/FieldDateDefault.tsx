import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useMemo, useRef } from "react";
import { toInstant, toLocal, type LocalDateTime } from "herp-times";
import FieldEditedUsersDefaultWrapper from "../../../forms/fieldsLayer/FieldEditedUsersDefault";
import { isFieldInputDisabled } from "../../FieldUtils";
import DateFieldInput, { type DateFieldInputTime } from "../dateOnly/DateFieldInput";
import { isValidDate, sameDate } from "../dateOnly/FieldDateOnlyDefault";
import { useDisplayTimeZone } from "../../../../utils/displayTimeZone";

/**
 * @file Default input widget of a date field: the herp-ui DatePicker (DateFieldInput) for its day.
 * The field stores a moment. The picker shows the day of that moment in the display zone, never in
 * the zone of the browser. A picked day keeps the stored time of day in the display zone. A new
 * value, and every value in a search form, starts at 00:00 in the display zone. With the widget
 * option withTime it is the herp-ui DateTimePicker: it shows the local time of the moment in the
 * display zone and writes the picked local time in that zone (to the minute). A search form stays
 * day only.
 */

interface IFieldDateDefaultConfiguration extends IValues {
    /** Shows and edits the time of day too. */
    withTime?: boolean;
    /** Minutes between two times with withTime, default 1. */
    minuteStep?: number;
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

/** The time part of the input, or undefined for a day-only input. A search form is always day only. */
function timeOf(configuration: IFieldDateDefaultConfiguration | undefined, mode: string | undefined): DateFieldInputTime | undefined {
    if (configuration?.withTime !== true || mode === "search") return undefined;
    const step = configuration.minuteStep;
    return { minuteStep: typeof step === "number" && step >= 1 ? step : undefined };
}

function FieldDateDefault(props: IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IFieldDateDefaultConfiguration>>) {
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration, widget } = props;
    const path = props.path ? props.path : [];
    const zone = useDisplayTimeZone();
    const time = timeOf(widget?.configuration, formConfiguration.mode);
    const storedDate = useMemo(() => toDateValue(value), [value]);
    const storedLocal = useMemo(() => localOf(storedDate, zone), [storedDate, zone]);
    const day = storedLocal ? storedLocal.slice(0, 10) : null;
    // "YYYY-MM-DDTHH:mm": the picker with time works to the minute.
    const dateTime = storedLocal ? storedLocal.slice(0, 16) : null;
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
            value={time ? dateTime : day}
            time={time}
            onValueChange={(next) => {
                // The picker with time hands a local date time. It becomes a moment without seconds.
                // The picker never hands the minute it shows, so an untouched value keeps its seconds
                // (and the second of two equal times on the day of the change to winter time).
                const date = next === null ? null : time ? toInstant(next, zone) : toDate(next);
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
