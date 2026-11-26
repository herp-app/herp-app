import type { IDateRangeValue, IFieldDateRange, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { Autocomplete, Button, DatePicker, DateTimePicker, Icon, IconButton, Popover, Switch, TextField } from "herp-ui";
import { useMemo, useRef, useState } from "react";
import FieldEditedUsersDefaultWrapper from "../../../forms/fieldsLayer/FieldEditedUsersDefault";
import FieldFocusingUsers from "../../../forms/fieldsLayer/FieldFocusingUsers";
import { useT } from "../../../translation/Translation";
import type { FieldInputMargin } from "../../FieldUtils";
import { getTextFieldOverrides, isFieldInputDisabled } from "../../FieldUtils";
import { useFieldPresentation } from "../../fieldPresentation";
import { getHid } from "../../../../utils/helper";
import { useDatePickerLocale } from "../../../../utils/dateFormats";
import { useDisplayTimeZone } from "../../../../utils/displayTimeZone";
import spacing from "../inputSpacing.module.css";
import styles from "./FieldDateRangeDefault.module.css";
import {
    firstProblem,
    fromPicker,
    inclusiveEndDay,
    newRange,
    pickerValue,
    rangeText,
    secondsOf,
    setLocalSeconds,
    toStored,
    withAllDay,
    withEnd,
    withStart,
    withZone,
    zoneOptions,
} from "./dateRangeEdit";

/**
 * @file Default input widget of a dateRange field. The field shows the range as text in the display
 * zone, and a calendar button opens a herp-ui Popover with the start, the end (DateTimePicker, or
 * DatePicker for all day), an all-day switch and the zone of the event. The zone is a list of the
 * zones as suggestions. It starts as the display zone and shows fully only when it differs. Every
 * change writes the whole value (startLocal, endLocal, allDay, timeZone), the server derives the
 * moments. The edit rules live in dateRangeEdit.ts. The problems of herp-times (for example an end
 * before the start) show as the error. The widget options minuteStep and withSeconds set the step of
 * the minutes and a seconds field beside each picker. The layout is plain on purpose.
 */

interface IFieldDateRangeDefaultConfiguration extends IValues {
    /** Minutes between two times, default 1. */
    minuteStep?: number;
    /** Also edits the seconds. */
    withSeconds?: boolean;
}

const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormal,
    dense: spacing.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormalLabelled,
    dense: spacing.spacingDenseLabelled,
    none: undefined,
};

/** The stored value when it looks like a dateRange, else null. */
function rangeOf(value: unknown): IDateRangeValue | null {
    if (typeof value !== "object" || value === null) return null;
    const range = value as Partial<IDateRangeValue>;
    return typeof range.startLocal === "string" && range.startLocal !== "" ? value as IDateRangeValue : null;
}

function FieldDateRangeDefault(props: IFieldsInputWidgetProps<IDateRangeValue, IFieldDateRange, IFieldWidget<IFieldDateRangeDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onBlur, onFocus, error, errorShow, focusingUsers, editedUsers, overrides, formConfiguration, widget } = props;
    const path = props.path ? props.path : [];
    const displayZone = useDisplayTimeZone();
    const locale = useDatePickerLocale();
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const configuration = widget?.configuration;
    const step = configuration?.minuteStep;
    const minuteStep = typeof step === "number" && step >= 1 ? step : undefined;
    const keepSeconds = configuration?.withSeconds === true;
    const id = getHid(field._hid);

    const stored = rangeOf(value);
    // The value last handed to the form: onBlur may run before the new value comes back as a prop.
    const latest = useRef<IDateRangeValue | null>(stored);
    latest.current = stored;
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const [zoneOpen, setZoneOpen] = useState(false);
    // Before there is a value, all day and the zone are only chosen here.
    const [draftAllDay, setDraftAllDay] = useState(false);
    const [draftZone, setDraftZone] = useState<string | undefined>(undefined);

    const allDay = stored ? stored.allDay === true : draftAllDay;
    const zone = stored ? stored.timeZone || displayZone : draftZone ?? displayZone;
    const zones = useMemo(() => zoneOptions(displayZone, zone), [displayZone, zone]);
    const problem = firstProblem(stored, displayZone);

    const write = (next: IDateRangeValue | null) => {
        const out = next ? toStored(next) : null;
        latest.current = out;
        onChange(out, path);
    };

    // A read-only field has a disabled input and button, so this never runs there.
    const open = (target: HTMLElement) => {
        setAnchor(target);
        onFocus();
    };

    const close = () => {
        setAnchor(null);
        setZoneOpen(false);
        onBlur(latest.current, path);
    };

    const changeStart = (next: string | null) => {
        if (next === null) {
            if (stored) write(null);
            return;
        }
        if (!stored) {
            write(newRange(next, allDay, zone));
            return;
        }
        write(withStart(stored, allDay ? next : fromPicker(next, stored.startLocal, keepSeconds), displayZone, keepSeconds));
    };

    const changeEnd = (next: string | null) => {
        if (!stored) return;
        if (next === null) {
            // An emptied end starts again with the default length.
            write(withStart({ ...stored, endLocal: "" }, stored.startLocal, displayZone));
            return;
        }
        write(withEnd(stored, allDay ? next : fromPicker(next, stored.endLocal, keepSeconds)));
    };

    const changeAllDay = (next: boolean) => {
        if (!stored) {
            setDraftAllDay(next);
            return;
        }
        // Back to timed the value takes the display zone, an all-day value has none.
        write(withAllDay(stored, next, displayZone));
    };

    const changeZone = (next: string | null) => {
        if (!next) return;
        if (!stored) {
            setDraftZone(next);
            return;
        }
        write(withZone(stored, next));
    };

    const changeSeconds = (part: "startLocal" | "endLocal", raw: string) => {
        const seconds = Number(raw);
        if (!stored || raw.trim() === "" || !Number.isInteger(seconds) || seconds < 0 || seconds > 59) return;
        const local = setLocalSeconds(stored[part], seconds);
        write(part === "startLocal" ? withStart(stored, local, displayZone) : withEnd(stored, local));
    };

    const invalid = !!problem || !!(errorShow && error);
    const helperText = problem
        ? t(problem.message)
        : errorShow && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const label = externalLabel ? undefined : t(field.label);
    const labelVisible = !!label && !textFieldOverrides.props.hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    const pickerShared = {
        locale,
        chooseYearLabel: t("Choose year"),
        size: "small" as const,
    };

    const secondsField = (part: "startLocal" | "endLocal", suffix: string) => keepSeconds && !allDay
        ? <TextField
            id={`${id}-${suffix}`}
            className={styles.seconds}
            label={t("Seconds")}
            size="small"
            type="number"
            inputMode="numeric"
            min={0}
            max={59}
            value={String(secondsOf(stored?.[part]))}
            disabled={!stored}
            onValueChange={(raw) => changeSeconds(part, raw)}
        />
        : null;

    const startPicker = allDay
        ? <DatePicker {...pickerShared} id={`${id}-start`} label={t("Start")} value={stored?.startLocal ?? null} onValueChange={changeStart} />
        : <DateTimePicker {...pickerShared} id={`${id}-start`} label={t("Start")} value={pickerValue(stored?.startLocal)} onValueChange={changeStart} minuteStep={minuteStep} />;

    const endError = problem?.field === "endLocal";
    const endShared = {
        ...pickerShared,
        id: `${id}-end`,
        label: t("End"),
        disabled: !stored,
        error: endError,
        helperText: endError && problem ? t(problem.message) : undefined,
        onValueChange: changeEnd,
    };
    const endPicker = allDay
        ? <DatePicker {...endShared} value={inclusiveEndDay(stored)} />
        : <DateTimePicker {...endShared} value={pickerValue(stored?.endLocal)} minuteStep={minuteStep} />;

    const zoneDiffers = zone !== displayZone;
    const zoneChooser = allDay ? null : zoneDiffers || zoneOpen
        ? <Autocomplete<string>
            id={`${id}-timeZone`}
            label={t("Time zone")}
            size="small"
            options={zones}
            value={zone}
            onChange={changeZone}
            disableClearable
            openLabel={t("Show options")}
            clearLabel={t("Clear")}
            noOptionsText={t("No time zone found")}
            error={problem?.field === "timeZone"}
        />
        : <Button variant="text" size="small" className={styles.zoneButton} onClick={() => setZoneOpen(true)}>
            {`${t("Time zone")}: ${zone}`}
        </Button>;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <TextField
            id={id}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={externalLabel}
            size={compact ? "small" : undefined}
            value={rangeText(stored, displayZone, locale)}
            readOnly
            disabled={disabled}
            required={!field.optional}
            error={invalid}
            helperText={helperText}
            onClick={(event) => open(event.currentTarget)}
            endAdornment={<>
                <IconButton
                    size="small"
                    aria-label={t("Edit date range")}
                    disabled={disabled}
                    onClick={(event) => open(event.currentTarget)}
                >
                    <Icon name="calendar_today" size="md" />
                </IconButton>
                <FieldFocusingUsers focusing={focusingUsers} />
            </>}
            {...textFieldOverrides.props}
        />
        <Popover open={anchor !== null} anchorEl={anchor} onClose={close} placement="bottom-end" aria-label={t(field.label)} className={styles.panel}>
            {/* The calendar of a picker opens in a portal, but Base UI follows the React tree, so a pick there keeps the popover open. */}
            <div className={styles.content}>
                <Switch id={`${id}-allDay`} label={t("All day")} checked={allDay} onCheckedChange={changeAllDay} size="small" />
                <div className={styles.row}>
                    {startPicker}
                    {secondsField("startLocal", "startSeconds")}
                </div>
                <div className={styles.row}>
                    {endPicker}
                    {secondsField("endLocal", "endSeconds")}
                </div>
                {zoneChooser}
                <div className={styles.actions}>
                    {field.optional && stored && <Button variant="text" size="small" onClick={() => write(null)}>{t("Clear")}</Button>}
                    <Button variant="text" size="small" onClick={close}>{t("Close")}</Button>
                </div>
            </div>
        </Popover>
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldDateRangeDefault.labelPlacement = "inherit" as const;

export default FieldDateRangeDefault;
