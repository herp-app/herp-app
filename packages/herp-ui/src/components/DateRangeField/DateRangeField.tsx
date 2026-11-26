import * as React from "react";
import { Autocomplete } from "../Autocomplete/Autocomplete";
import { Button } from "../Button/Button";
import { DatePicker } from "../DatePicker/DatePicker";
import { DateTimePicker } from "../DatePicker/DateTimePicker";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import { Popover } from "../Popover/Popover";
import { Switch } from "../Switch/Switch";
import { TextField } from "../TextField/TextField";
import styles from "./DateRangeField.module.css";

/**
 * @file herp-ui DateRangeField: a time span as one field. The box shows the range as text, which the
 * caller formats (herp-ui does not convert zones), read only, with a calendar button. The button or
 * a click on the box opens a Popover with an all-day switch, the start and the end (DateTimePicker,
 * or DatePicker for all day), a seconds field beside each picker (`withSeconds`), the zone of the
 * range and the buttons Clear (only with `onClear`) and Close. The zone starts folded to a button
 * "Time zone: X" while `foldTimeZone` is set, a click shows the chooser, and it folds again when the
 * popover closes. All values are plain local strings, the field reports each change on its own
 * (start, end, all day, zone) and keeps no value: the edit rules (keep the length when the start
 * moves, the default length of a new range, ...) stay with the caller. The end of an all-day range
 * is its last day. The end is disabled while there is no start. Validity comes only from props
 * (`error`, `endError`, `timeZoneError`). The ids of the parts are the field id plus "-start",
 * "-end", "-allDay", "-timeZone", "-startSeconds" and "-endSeconds".
 */

/** The texts of the field, already translated. Each has an English default. */
export interface DateRangeFieldLabels {
    /** Accessible name of the calendar button. */
    edit: string;
    start: string;
    end: string;
    allDay: string;
    /** Label of the zone chooser, and the start of the folded zone button ("Time zone: Europe/Berlin"). */
    timeZone: string;
    seconds: string;
    clear: string;
    close: string;
    /** Accessible name of the calendar's month heading button that opens the years. */
    chooseYear: string;
    /** Accessible name of the zone chooser's open button. */
    showOptions: string;
    /** Text of the zone chooser when no zone matches. */
    noTimeZone: string;
}

const DEFAULT_LABELS: DateRangeFieldLabels = {
    edit: "Edit date range",
    start: "Start",
    end: "End",
    allDay: "All day",
    timeZone: "Time zone",
    seconds: "Seconds",
    clear: "Clear",
    close: "Close",
    chooseYear: "Choose year",
    showOptions: "Show options",
    noTimeZone: "No time zone found",
};

export interface DateRangeFieldProps {
    /** The label above the box, already translated. */
    label?: React.ReactNode;
    /** Keeps the label for screen readers only. */
    hideLabel?: boolean;
    /** Text below the box (the error text while `error`), already translated. */
    helperText?: React.ReactNode;
    /** Marks the box invalid. */
    error?: boolean;
    /** Unsaved value: the warning border. */
    changed?: boolean;
    required?: boolean;
    /** The popover cannot be opened. */
    disabled?: boolean;
    /** `medium` (36px, default) or `small` (32px), for the box. The popover's fields are always small. */
    size?: "medium" | "small";
    placeholder?: string;
    autoFocus?: boolean;
    /** The range as text in the box, formatted by the caller. */
    text: string;
    /** The start: a day "YYYY-MM-DD" for all day, else a local time "YYYY-MM-DDTHH:mm" (with ":ss" for seconds), or null. */
    start: string | null;
    /** The end in the same form. For all day the last day of the range. */
    end: string | null;
    allDay: boolean;
    /** Called with the new start, or null when the start picker is emptied. */
    onStartChange: (start: string | null) => void;
    /** Called with the new end (all day: the new last day), or null when the end picker is emptied. */
    onEndChange: (end: string | null) => void;
    onAllDayChange: (allDay: boolean) => void;
    /** The zone of the range (an IANA name). Without it, and for all day, there is no zone chooser. */
    timeZone?: string;
    /** The zones to choose from. */
    timeZoneOptions?: ReadonlyArray<string>;
    /** Shows the zone as a small button until it is clicked, e.g. while it is the display zone. */
    foldTimeZone?: boolean;
    onTimeZoneChange?: (timeZone: string) => void;
    /** Marks the end invalid, with its own text below it. */
    endError?: boolean;
    endHelperText?: React.ReactNode;
    /** Marks the zone chooser invalid. */
    timeZoneError?: boolean;
    /** Shows a Clear button in the popover that calls it. */
    onClear?: () => void;
    /** Called when the popover opens and when it closes. */
    onOpen?: () => void;
    onClose?: () => void;
    /** Minutes between two times, best a divisor of 60, default 1. */
    minuteStep?: number;
    /** Also edits the seconds of a timed range, in a field beside each picker. */
    withSeconds?: boolean;
    /** BCP 47 locale of the pickers (e.g. "de-DE"), default the browser's. */
    locale?: string;
    /** The texts, already translated. Missing ones stay English. */
    labels?: Partial<DateRangeFieldLabels>;
    /** Content after the text, before the calendar button, e.g. presence avatars. */
    endAdornment?: React.ReactNode;
    /** Id of the box. The parts get it with a suffix. */
    id?: string;
    /** Class on the root element (layout only, the root has no outer margin). */
    className?: string;
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::(\d{2}))?$/;

/** The seconds of a local time, 0 when it has none. */
function secondsOf(local: string | null): number {
    const match = local ? LOCAL_TIME.exec(local) : null;
    return match?.[1] ? Number(match[1]) : 0;
}

/** The local time with these seconds. Zero seconds are left out. */
function withSecondsOf(local: string, seconds: number): string {
    const minute = local.slice(0, 16);
    return seconds === 0 ? minute : `${minute}:${String(seconds).padStart(2, "0")}`;
}

/** The seconds typed into a seconds field, or null when they are no whole number from 0 to 59. */
function parseSeconds(raw: string): number | null {
    const seconds = Number(raw);
    return raw.trim() === "" || !Number.isInteger(seconds) || seconds < 0 || seconds > 59 ? null : seconds;
}

export const DateRangeField = React.forwardRef<HTMLInputElement, DateRangeFieldProps>(function DateRangeField(props, ref) {
    const {
        label,
        hideLabel = false,
        helperText,
        error = false,
        changed = false,
        required = false,
        disabled = false,
        size = "medium",
        placeholder,
        autoFocus,
        text,
        start,
        end,
        allDay,
        onStartChange,
        onEndChange,
        onAllDayChange,
        timeZone,
        timeZoneOptions = [],
        foldTimeZone = false,
        onTimeZoneChange,
        endError = false,
        endHelperText,
        timeZoneError = false,
        onClear,
        onOpen,
        onClose,
        minuteStep,
        withSeconds = false,
        locale,
        labels: labelsProp,
        endAdornment,
        id: idProp,
        className,
    } = props;

    const labels = { ...DEFAULT_LABELS, ...labelsProp };
    const autoId = React.useId();
    const id = idProp ?? autoId;
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    const [zoneOpen, setZoneOpen] = React.useState(false);

    const open = (target: HTMLElement) => {
        if (disabled || anchor !== null) return;
        setAnchor(target);
        onOpen?.();
    };

    const close = () => {
        setAnchor(null);
        setZoneOpen(false);
        onClose?.();
    };

    // A picker works to the minute. With seconds on, a picked time keeps the seconds it had.
    const fromPicker = (next: string | null, before: string | null): string | null =>
        next === null || allDay || !withSeconds ? next : withSecondsOf(next, secondsOf(before));

    // Seconds only go on a local time. A day or a broken value would become "YYYY-MM-DD:ss".
    const hasTime = (local: string | null): local is string => local !== null && LOCAL_TIME.test(local);

    const changeSeconds = (raw: string, local: string | null, report: (next: string) => void) => {
        const seconds = parseSeconds(raw);
        if (!hasTime(local) || seconds === null) return;
        report(withSecondsOf(local, seconds));
    };

    const pickerShared = { locale, chooseYearLabel: labels.chooseYear, size: "small" as const };
    const showSeconds = withSeconds && !allDay;

    const secondsField = (part: "start" | "end", local: string | null, report: (next: string) => void) => showSeconds
        ? <TextField
            id={`${id}-${part}Seconds`}
            className={styles.seconds}
            label={labels.seconds}
            size="small"
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            value={String(secondsOf(local))}
            disabled={!hasTime(local)}
            onValueChange={(raw) => changeSeconds(raw, local, report)}
        />
        : null;

    const startShared = {
        ...pickerShared,
        id: `${id}-start`,
        label: labels.start,
        onValueChange: (next: string | null) => onStartChange(fromPicker(next, start)),
    };
    const startPicker = allDay
        ? <DatePicker {...startShared} value={start} />
        : <DateTimePicker {...startShared} value={start === null ? null : start.slice(0, 16)} minuteStep={minuteStep} />;

    const endShared = {
        ...pickerShared,
        id: `${id}-end`,
        label: labels.end,
        disabled: start === null,
        error: endError,
        helperText: endHelperText,
        onValueChange: (next: string | null) => onEndChange(fromPicker(next, end)),
    };
    const endPicker = allDay
        ? <DatePicker {...endShared} value={end} />
        : <DateTimePicker {...endShared} value={end === null ? null : end.slice(0, 16)} minuteStep={minuteStep} />;

    let zoneChooser: React.ReactNode = null;
    if (!allDay && timeZone !== undefined) {
        zoneChooser = foldTimeZone && !zoneOpen
            ? <Button variant="text" size="small" className={styles.zoneButton} onClick={() => setZoneOpen(true)}>
                {`${labels.timeZone}: ${timeZone}`}
            </Button>
            : <Autocomplete<string>
                id={`${id}-timeZone`}
                label={labels.timeZone}
                size="small"
                options={timeZoneOptions}
                value={timeZone}
                onChange={(next) => {
                    if (next) onTimeZoneChange?.(next);
                }}
                disableClearable
                openLabel={labels.showOptions}
                clearLabel={labels.clear}
                noOptionsText={labels.noTimeZone}
                error={timeZoneError}
            />;
    }

    return (
        <div className={className}>
            <TextField
                ref={ref}
                id={id}
                label={label}
                hideLabel={hideLabel}
                helperText={helperText}
                error={error}
                changed={changed}
                required={required}
                disabled={disabled}
                size={size}
                placeholder={placeholder}
                autoFocus={autoFocus}
                value={text}
                readOnly
                onClick={(event) => open(event.currentTarget)}
                endAdornment={<>
                    {endAdornment}
                    <IconButton size="small" aria-label={labels.edit} disabled={disabled} onClick={(event) => open(event.currentTarget)}>
                        <Icon name="calendar_today" size="md" />
                    </IconButton>
                </>}
            />
            <Popover
                open={anchor !== null}
                anchorEl={anchor}
                onClose={close}
                placement="bottom-end"
                aria-label={typeof label === "string" ? label : labels.edit}
                className={styles.panel}
            >
                {/* The calendar of a picker opens in a portal, but Base UI follows the React tree, so a pick there keeps the popover open. */}
                <div className={styles.content}>
                    <Switch id={`${id}-allDay`} label={labels.allDay} checked={allDay} onCheckedChange={onAllDayChange} size="small" />
                    <div className={styles.row}>
                        {startPicker}
                        {secondsField("start", start, onStartChange)}
                    </div>
                    <div className={styles.row}>
                        {endPicker}
                        {secondsField("end", end, onEndChange)}
                    </div>
                    {zoneChooser}
                    <div className={styles.actions}>
                        {onClear && start !== null && <Button variant="text" size="small" onClick={onClear}>{labels.clear}</Button>}
                        <Button variant="text" size="small" onClick={close}>{labels.close}</Button>
                    </div>
                </div>
            </Popover>
        </div>
    );
});

DateRangeField.displayName = "DateRangeField";
