import * as React from "react";
import type { Time } from "@internationalized/date";
import { DateInput, DateSegment, I18nProvider, Label, Text, TimeField as AriaTimeField } from "react-aria-components";
import { cx } from "../../utils/cx";
import { TIME_VALUE } from "../../utils/timeValue";
import frame from "../FieldFrame/FieldFrame.module.css";
import { hasContent } from "../FieldFrame/FieldFrame";
import { Icon } from "../Icon/Icon";
import picker from "../DatePicker/DatePicker.module.css";
import styles from "./TimeField.module.css";
import { useTimeDraft } from "./useTimeDraft";

/**
 * @file herp-ui TimeField on React Aria TimeField (date/time behaviour comes from React Aria, see the
 * README): a field in the look of the DatePicker, with the same states (`error`, `changed`, `locked`,
 * `disabled`, `readOnly`, `small`), label above and helper text below from FieldFrame's styles, and a
 * clock icon at the box's end. The time is typed in segments. The shown hour cycle follows the locale
 * (de-DE 14:30, en-US 02:30 PM). The value is always the text "HH:mm" in 24 h, or null, and has no
 * zone: the caller converts with herp-times. `minuteStep` lets the arrow keys go from step to step
 * and rounds a typed minute, `minTime` / `maxTime` hold the reported time in range. A half-typed
 * time is never reported, and a field left with a cleared segment shows the stored time again (see
 * useTimeDraft). Validity comes only from `error`.
 */

export interface TimeFieldProps {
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
    /** Controlled value: "HH:mm" in 24 h ("14:30") or null. Leave `undefined` for an uncontrolled field. */
    value?: string | null;
    /** Initial value of an uncontrolled field. */
    defaultValue?: string | null;
    /** Called with the complete time ("HH:mm") or null when cleared, never with a half-typed time. */
    onValueChange?: (value: string | null) => void;
    /** Minutes between two allowed times, best a divisor of 60 (5, 10, 15, 30), default 1. */
    minuteStep?: number;
    /** Earliest and latest time that is reported ("HH:mm"). A time typed outside becomes the bound. */
    minTime?: string;
    maxTime?: string;
    /** BCP 47 locale for the hour cycle and the segment order (e.g. "de-DE"), default the browser's. */
    locale?: string;
    /** Content before the time, e.g. a prefix. */
    startAdornment?: React.ReactNode;
    /** Content after the time, before the clock icon, e.g. presence avatars. */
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

export const TimeField = React.forwardRef<HTMLDivElement, TimeFieldProps>(function TimeField(props, ref) {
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
        minTime,
        maxTime,
        locale,
        startAdornment,
        endAdornment,
        onFocus,
        onBlur,
        name,
        id,
        className,
    } = props;

    const rootRef = React.useRef<HTMLDivElement>(null);
    const time = useTimeDraft<Time>({ kind: TIME_VALUE, value, defaultValue, onValueChange, minuteStep, min: minTime, max: maxTime });
    const fixed = readOnly || locked;

    const field = (
        <AriaTimeField<Time>
            key={time.resetKey}
            ref={ref}
            id={id}
            className={styles.field}
            value={time.draft}
            onChange={time.onChange}
            onFocusChange={(focused) => time.onFocusChange(focused, rootRef.current)}
            isDisabled={disabled}
            isReadOnly={fixed}
            isRequired={required}
            isInvalid={error}
            validationBehavior="aria"
            // "09:05" as the DatePicker shows its days, so times line up in lists and tables.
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
            <div className={frame.control}>
                {hasContent(startAdornment) && <span className={frame.adornment}>{startAdornment}</span>}
                <DateInput className={picker.input}>
                    {(segment) => <DateSegment segment={segment} className={picker.segment} />}
                </DateInput>
                {hasContent(endAdornment) && <span className={frame.adornment}>{endAdornment}</span>}
                {!locked && <Icon name="schedule" size="md" className={styles.clockIcon} />}
            </div>
            {hasContent(helperText) && <Text slot={error ? "errorMessage" : "description"} className={frame.helperText}>{helperText}</Text>}
        </AriaTimeField>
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
            onKeyDownCapture={time.onKeyDownCapture}
            onFocusCapture={time.onFocusCapture}
        >
            {/* Own hidden input: React Aria's would carry seconds and the typed draft, not the reported value. */}
            {name !== undefined && <input type="hidden" name={name} value={time.current === null ? "" : TIME_VALUE.format(time.current)} />}
            {locale !== undefined ? <I18nProvider locale={locale}>{field}</I18nProvider> : field}
        </div>
    );
});

TimeField.displayName = "TimeField";
