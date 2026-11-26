import * as React from "react";
import { toCalendarDate, type CalendarDateTime } from "@internationalized/date";
import {
    Button as AriaButton,
    Calendar,
    DateInput,
    DatePicker as AriaDatePicker,
    DateSegment,
    Dialog,
    Group,
    I18nProvider,
    Label,
    Popover,
    Text,
} from "react-aria-components";
import { cx } from "../../utils/cx";
import { DATE_TIME_VALUE } from "../../utils/timeValue";
import frame from "../FieldFrame/FieldFrame.module.css";
import { hasContent } from "../FieldFrame/FieldFrame";
import { Icon } from "../Icon/Icon";
import { useTimeDraft } from "../TimeField/useTimeDraft";
import { CalendarBody } from "./CalendarBody";
import styles from "./DatePicker.module.css";

/**
 * @file herp-ui DateTimePicker on React Aria DatePicker with minute granularity: the DatePicker
 * (same box, states, calendar popup and styles, so it lives in the DatePicker's folder) with time
 * segments after the date. The hour cycle follows the locale (de-DE 24.11.2026, 14:30, en-US
 * 11/24/2026, 02:30 PM). The value is a local date time "YYYY-MM-DDTHH:mm", or null, without zone:
 * herp-ui never converts zones, the caller does it with herp-times (a value with a zone or an offset
 * shows as empty). A day picked in the calendar keeps the time (React Aria, an empty field takes
 * 00:00). `minDate` / `maxDate` disable the days outside and hold the reported value in range,
 * `minuteStep` lets the arrow keys go from step to step and rounds a typed minute. A half-typed
 * value (time missing, a short year) is never reported, and a field left half typed shows the stored
 * value again (see useTimeDraft). Validity comes only from `error`.
 */

export interface DateTimePickerProps {
    /** The label above the box, already translated. */
    label?: React.ReactNode;
    /** Keeps the label for screen readers only. */
    hideLabel?: boolean;
    /** Text below the box (the error text while `error`), already translated. */
    helperText?: React.ReactNode;
    /** Marks the field invalid. */
    error?: boolean;
    /** Unsaved value: the warning border. */
    changed?: boolean;
    /** Read-only without a box (the field cannot be edited here). */
    locked?: boolean;
    required?: boolean;
    disabled?: boolean;
    readOnly?: boolean;
    /** `medium` (36px, default) or `small` (32px). */
    size?: "medium" | "small";
    /** Controlled value: a local date time "2026-11-24T14:30" or null. Leave `undefined` for an uncontrolled field. */
    value?: string | null;
    /** Initial value of an uncontrolled field. */
    defaultValue?: string | null;
    /** Called with the complete local date time ("YYYY-MM-DDTHH:mm") or null when cleared, never with a half-typed one. */
    onValueChange?: (value: string | null) => void;
    /** Minutes between two allowed times, best a divisor of 60 (5, 10, 15, 30), default 1. */
    minuteStep?: number;
    /** Earliest and latest local date time ("YYYY-MM-DDTHH:mm", a day alone is 00:00). Days outside cannot be picked. */
    minDate?: string;
    maxDate?: string;
    /** BCP 47 locale for the segment order, the hour cycle, month and day names (e.g. "de-DE"), default the browser's. */
    locale?: string;
    /** Accessible name of the month heading's button that opens the years, already translated, default "Choose year". */
    chooseYearLabel?: string;
    /** Content before the value, e.g. a prefix. */
    startAdornment?: React.ReactNode;
    /** Content after the value, before the calendar button, e.g. presence avatars. */
    endAdornment?: React.ReactNode;
    onFocus?: (event: React.FocusEvent) => void;
    onBlur?: (event: React.FocusEvent) => void;
    /** Form field name of a hidden input that carries the reported value (empty when there is none). */
    name?: string;
    /** Id of the field. */
    id?: string;
    /** Class on the root element (layout only, the root has no outer margin). */
    className?: string;
}

export const DateTimePicker = React.forwardRef<HTMLDivElement, DateTimePickerProps>(function DateTimePicker(props, ref) {
    const {
        label,
        hideLabel = false,
        helperText,
        error = false,
        changed = false,
        locked = false,
        required = false,
        disabled = false,
        readOnly = false,
        size = "medium",
        value,
        defaultValue,
        onValueChange,
        minuteStep,
        minDate,
        maxDate,
        locale,
        chooseYearLabel = "Choose year",
        startAdornment,
        endAdornment,
        onFocus,
        onBlur,
        name,
        id,
        className,
    } = props;

    const rootRef = React.useRef<HTMLDivElement>(null);
    const dateTime = useTimeDraft<CalendarDateTime>({
        kind: DATE_TIME_VALUE,
        value,
        defaultValue,
        onValueChange,
        minuteStep,
        min: minDate,
        max: maxDate,
    });
    // The calendar only needs the days: the time of a bound is held by useTimeDraft.
    const minDay = React.useMemo(() => {
        const bound = DATE_TIME_VALUE.parse(minDate);
        return bound ? toCalendarDate(bound) : undefined;
    }, [minDate]);
    const maxDay = React.useMemo(() => {
        const bound = DATE_TIME_VALUE.parse(maxDate);
        return bound ? toCalendarDate(bound) : undefined;
    }, [maxDate]);
    const fixed = readOnly || locked;

    const picker = (
        <AriaDatePicker<CalendarDateTime>
            key={dateTime.resetKey}
            ref={ref}
            id={id}
            className={styles.picker}
            granularity="minute"
            value={dateTime.draft}
            onChange={dateTime.onChange}
            onFocusChange={(focused) => dateTime.onFocusChange(focused, rootRef.current)}
            minValue={minDay}
            maxValue={maxDay}
            isDisabled={disabled}
            isReadOnly={fixed}
            isRequired={required}
            isInvalid={error}
            validationBehavior="aria"
            // "04.11.2026, 09:05" as the app showed it, so values line up in lists and tables.
            shouldForceLeadingZeros
            onFocus={onFocus}
            onBlur={onBlur}
        >
            {hasContent(label) && (
                <Label className={cx(frame.label, hideLabel && frame.visuallyHidden)}>
                    {label}
                    {required && <span className={frame.requiredMark} aria-hidden="true">{" *"}</span>}
                </Label>
            )}
            <Group className={frame.control}>
                {hasContent(startAdornment) && <span className={frame.adornment}>{startAdornment}</span>}
                <DateInput className={styles.input}>
                    {(segment) => <DateSegment segment={segment} className={styles.segment} />}
                </DateInput>
                {hasContent(endAdornment) && <span className={frame.adornment}>{endAdornment}</span>}
                {!fixed && (
                    <AriaButton className={styles.calendarButton}>
                        <Icon name="calendar_today" size="md" />
                    </AriaButton>
                )}
            </Group>
            {hasContent(helperText) && <Text slot={error ? "errorMessage" : "description"} className={frame.helperText}>{helperText}</Text>}
            <Popover className={styles.popover} placement="bottom end" offset={4}>
                <Dialog className={styles.dialog}>
                    <Calendar className={styles.calendar}>
                        {(renderProps) => <CalendarBody state={renderProps.state} chooseYearLabel={chooseYearLabel} />}
                    </Calendar>
                </Dialog>
            </Popover>
        </AriaDatePicker>
    );

    return (
        <div
            ref={rootRef}
            className={cx(frame.root, className)}
            data-size={size}
            data-invalid={error ? "" : undefined}
            data-disabled={disabled ? "" : undefined}
            data-changed={changed ? "" : undefined}
            data-locked={locked ? "" : undefined}
            onKeyDownCapture={dateTime.onKeyDownCapture}
            onFocusCapture={dateTime.onFocusCapture}
        >
            {/* Own hidden input: React Aria's would carry seconds and the typed draft, not the reported value. */}
            {name !== undefined && <input type="hidden" name={name} value={dateTime.current === null ? "" : DATE_TIME_VALUE.format(dateTime.current)} />}
            {locale !== undefined ? <I18nProvider locale={locale}>{picker}</I18nProvider> : picker}
        </div>
    );
});

DateTimePicker.displayName = "DateTimePicker";
