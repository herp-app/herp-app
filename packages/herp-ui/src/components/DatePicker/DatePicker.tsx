import * as React from "react";
import { CalendarDate, DateFormatter, parseDate } from "@internationalized/date";
import {
    Button as AriaButton,
    Calendar,
    CalendarCell,
    CalendarGrid,
    CalendarYearPicker,
    DateInput,
    DatePicker as AriaDatePicker,
    DateSegment,
    Dialog,
    Group,
    I18nProvider,
    Label,
    ListBox,
    ListBoxItem,
    Popover,
    Text,
    useLocale,
    type CalendarRenderProps,
} from "react-aria-components";
import { cx } from "../../utils/cx";
import frame from "../FieldFrame/FieldFrame.module.css";
import { hasContent } from "../FieldFrame/FieldFrame";
import { useFieldHighlight } from "../FieldHighlight/FieldHighlight";
import { Icon } from "../Icon/Icon";
import styles from "./DatePicker.module.css";

/**
 * @file herp-ui DatePicker on React Aria DatePicker (date/time behaviour comes from React Aria, see
 * the README): a field in the look of TextField — label above, the same box, states (`error`,
 * `changed`, `locked`, `disabled`, `small`) and helper text below, from FieldFrame's styles — whose
 * date is typed in segments ordered by the locale (de-DE: TT.MM.JJJJ, always two-digit day and month) or picked from a calendar that
 * opens from the button on the right. The value is a date without time as an ISO string
 * ("2026-11-17", or null), so no time zone can shift it; a half-typed date is never reported — React
 * Aria reports every complete set of segments, also the year 202 while "2025" is typed, so the field
 * keeps a year below 1000 to itself; left half typed (a short year or a cleared segment) it shows the
 * stored date again (controlled). The
 * calendar: the month heading is a button that switches to a grid of years (as MUI's year view; a
 * year picked goes back to its days, the month kept), previous / next beside it, round 36px days,
 * today ringed, the chosen day filled in the readable blue. `locale` sets the order and the names (default: the browser's). Validity comes
 * only from `error`.
 */

export interface DatePickerProps {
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
    /** Controlled value: an ISO date ("2026-11-17") or null; leave `undefined` for an uncontrolled field. */
    value?: string | null;
    /** Initial value of an uncontrolled field. */
    defaultValue?: string | null;
    /** Called with the complete date (ISO) or null when cleared; never with a half-typed date. */
    onValueChange?: (value: string | null) => void;
    /** Earliest and latest date that can be picked (ISO). */
    minDate?: string;
    maxDate?: string;
    /** BCP 47 locale for the segment order, month and day names (e.g. "de-DE"); default the browser's. */
    locale?: string;
    /** Accessible name of the month heading's button that opens the years, already translated; default "Choose year". */
    chooseYearLabel?: string;
    /** Content before the date, e.g. a prefix. */
    startAdornment?: React.ReactNode;
    /** Content after the date, before the calendar button, e.g. presence avatars. */
    endAdornment?: React.ReactNode;
    onFocus?: (event: React.FocusEvent) => void;
    onBlur?: (event: React.FocusEvent) => void;
    /** Form field name of the hidden input. */
    name?: string;
    /** Id of the field. */
    id?: string;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

/** ISO date → CalendarDate; null for empty or unreadable text. */
function toCalendarDate(value: string | null | undefined): CalendarDate | null {
    if (!value) {
        return null;
    }
    try {
        return parseDate(value.slice(0, 10));
    } catch {
        return null;
    }
}

/** Years shown in the year grid: a century around the shown year (MUI shows 1900–2099). */
const VISIBLE_YEARS = 101;

/** The calendar's content: the header and either the days or the year grid. */
function CalendarBody(props: { state: CalendarRenderProps["state"]; chooseYearLabel: string }) {
    const { state, chooseYearLabel } = props;
    const { locale } = useLocale();
    const [view, setView] = React.useState<"day" | "year">("day");
    const yearsRef = React.useRef<HTMLDivElement>(null);
    // The years open on the shown one, centred, not on the first of the century.
    React.useEffect(() => {
        if (view === "year") {
            yearsRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView?.({ block: "center" });
        }
    }, [view]);
    const title = React.useMemo(
        () => new DateFormatter(locale, { month: "long", year: "numeric", timeZone: state.timeZone })
            .format(state.visibleRange.start.toDate(state.timeZone)),
        [locale, state.timeZone, state.visibleRange.start],
    );

    return (
        <>
            <header className={styles.calendarHeader}>
                {/* `slot={null}`: not one of the calendar's previous / next buttons. */}
                <AriaButton
                    slot={null}
                    className={styles.titleButton}
                    aria-label={`${title}, ${chooseYearLabel}`}
                    aria-expanded={view === "year"}
                    onPress={() => setView(view === "day" ? "year" : "day")}
                >
                    {title}
                    <Icon name="arrow_drop_down" size="md" className={styles.titleIcon} />
                </AriaButton>
                {view === "day" && (
                    <>
                        <AriaButton slot="previous" className={styles.navButton}><Icon name="chevron_left" size="md" /></AriaButton>
                        <AriaButton slot="next" className={styles.navButton}><Icon name="chevron_right" size="md" /></AriaButton>
                    </>
                )}
            </header>
            {view === "day"
                ? (
                    <CalendarGrid className={styles.grid}>
                        {(date) => <CalendarCell date={date} className={styles.day} />}
                    </CalendarGrid>
                )
                : (
                    <CalendarYearPicker visibleYears={VISIBLE_YEARS}>
                        {({ "aria-label": ariaLabel, value, onChange, items }) => (
                            <ListBox
                                ref={yearsRef}
                                aria-label={ariaLabel}
                                className={styles.years}
                                layout="grid"
                                selectionMode="single"
                                selectedKeys={[value]}
                                autoFocus
                                items={items}
                                onSelectionChange={(keys) => {
                                    // A press on the shown year deselects it: then only go back to the days.
                                    const next = keys === "all" ? undefined : [...keys][0];
                                    if (next !== undefined) {
                                        onChange(next);
                                    }
                                    setView("day");
                                }}
                            >
                                {(item) => <ListBoxItem id={item.id} textValue={item.formatted} className={styles.year}>{item.formatted}</ListBoxItem>}
                            </ListBox>
                        )}
                    </CalendarYearPicker>
                )}
        </>
    );
}

/** A year below 1000 is a year still being typed ("2", "20", "202"), never a date herp stores. */
function isHalfTyped(date: CalendarDate | null): boolean {
    return date !== null && date.year < 1000;
}

function sameDay(a: CalendarDate | null, b: CalendarDate | null): boolean {
    return a === null || b === null ? a === b : a.compare(b) === 0;
}

export const DatePicker = React.forwardRef<HTMLDivElement, DatePickerProps>(function DatePicker(props, ref) {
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
    const highlight = useFieldHighlight();

    const controlled = value !== undefined;
    const external = React.useMemo(() => (value !== undefined ? toCalendarDate(value) : null), [value]);
    // What the segments show. It differs from `value` only while a year is half typed: React Aria
    // reports "202" as the year 202, the field keeps it here and does not report it.
    const [draft, setDraft] = React.useState<CalendarDate | null>(external);
    React.useEffect(() => {
        setDraft((current) => (sameDay(current, external) ? current : external));
    }, [external]);
    const fixed = readOnly || locked;
    const rootRef = React.useRef<HTMLDivElement>(null);
    // Remounts the segments, so they show the stored date again (React Aria keeps cleared segments).
    const [resetKey, setResetKey] = React.useState(0);

    const handleChange = (next: CalendarDate | null) => {
        setDraft(next);
        if (!isHalfTyped(next)) {
            onValueChange?.(next ? next.toString() : null);
        }
    };

    const picker = (
        <AriaDatePicker<CalendarDate>
            key={resetKey}
            ref={ref}
            id={id}
            name={name}
            className={styles.picker}
            value={controlled ? draft : undefined}
            defaultValue={defaultValue !== undefined ? toCalendarDate(defaultValue) : undefined}
            onChange={handleChange}
            onFocusChange={(focused) => {
                // Leaving the field half typed (a short year, or a stored date with a cleared segment)
                // shows the stored date again, as the MUI picker's widgets did.
                const clearedSegment = external !== null && rootRef.current?.querySelector("[role=spinbutton][data-placeholder]") != null;
                if (!focused && controlled && (isHalfTyped(draft) || clearedSegment)) {
                    setDraft(external);
                    setResetKey((key) => key + 1);
                }
            }}
            minValue={toCalendarDate(minDate) ?? undefined}
            maxValue={toCalendarDate(maxDate) ?? undefined}
            isDisabled={disabled}
            isReadOnly={fixed}
            isRequired={required}
            isInvalid={error}
            validationBehavior="aria"
            // "04.11.2026" as the app showed it, so dates line up in lists and tables.
            shouldForceLeadingZeros
            onFocus={onFocus}
            onBlur={onBlur}
        >
            {hasContent(label) && (
                <Label className={cx(frame.label, hideLabel && frame.visuallyHidden)}>
                    {label}
                    {required && <span className={frame.requiredMark} aria-hidden="true">{" *"}</span>}
                    {locked && <Icon name="lock" size="sm" className={frame.lockIcon} />}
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
            data-highlight={highlight}
        >
            {locale !== undefined ? <I18nProvider locale={locale}>{picker}</I18nProvider> : picker}
        </div>
    );
});

DatePicker.displayName = "DatePicker";
