import type { IDateRangeValue, IFieldDateRange, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { DateRangeField } from "herp-ui";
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
import {
    firstProblem,
    inclusiveEndDay,
    newRange,
    rangeText,
    toStored,
    withAllDay,
    withEnd,
    withStart,
    withZone,
    zoneOptions,
} from "./dateRangeEdit";

/**
 * @file Default input widget of a dateRange field, on the herp-ui DateRangeField. The field shows the
 * range as text in the display zone, and its popover edits the start, the end, all day and the zone
 * of the event. The zone starts as the display zone and shows fully only when it differs. This file
 * only joins the field to the form: every change writes the whole value (startLocal, endLocal,
 * allDay, timeZone) by the edit rules of dateRangeEdit.ts, the server derives the moments. The
 * problems of herp-times (for example an end before the start) show as the error. The widget options
 * minuteStep and withSeconds set the step of the minutes and a seconds field beside each picker.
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

    const stored = rangeOf(value);
    // The value last handed to the form: onBlur may run before the new value comes back as a prop.
    const latest = useRef<IDateRangeValue | null>(stored);
    latest.current = stored;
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

    const changeStart = (next: string | null) => {
        if (next === null) {
            if (stored) write(null);
            return;
        }
        write(stored ? withStart(stored, next, displayZone, keepSeconds) : newRange(next, allDay, zone));
    };

    const changeEnd = (next: string | null) => {
        if (!stored) return;
        if (next === null) {
            // An emptied end starts again with the default length.
            write(withStart({ ...stored, endLocal: "" }, stored.startLocal, displayZone));
            return;
        }
        write(withEnd(stored, next));
    };

    const changeAllDay = (next: boolean) => {
        if (!stored) {
            setDraftAllDay(next);
            return;
        }
        // Back to timed the value takes the display zone, an all-day value has none.
        write(withAllDay(stored, next, displayZone));
    };

    const changeZone = (next: string) => {
        if (!stored) {
            setDraftZone(next);
            return;
        }
        write(withZone(stored, next));
    };

    const invalid = !!problem || !!(errorShow && error);
    const helperText = problem
        ? t(problem.message)
        : errorShow && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel === true;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";
    const endError = problem?.field === "endLocal";

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <DateRangeField
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={hideLabel}
            size={compact ? "small" : undefined}
            placeholder={textFieldOverrides.props.placeholder}
            autoFocus={textFieldOverrides.props.autoFocus}
            required={!field.optional}
            disabled={disabled}
            error={invalid}
            helperText={helperText}
            text={rangeText(stored, displayZone, locale)}
            start={stored?.startLocal ?? null}
            end={allDay ? inclusiveEndDay(stored) : stored?.endLocal ?? null}
            allDay={allDay}
            onStartChange={changeStart}
            onEndChange={changeEnd}
            onAllDayChange={changeAllDay}
            timeZone={allDay ? undefined : zone}
            timeZoneOptions={zones}
            foldTimeZone={zone === displayZone}
            onTimeZoneChange={changeZone}
            endError={endError}
            endHelperText={endError && problem ? t(problem.message) : undefined}
            timeZoneError={problem?.field === "timeZone"}
            onClear={field.optional ? () => write(null) : undefined}
            onOpen={onFocus}
            onClose={() => onBlur(latest.current, path)}
            minuteStep={minuteStep}
            withSeconds={keepSeconds}
            locale={locale}
            labels={{
                edit: t("Edit date range"),
                start: t("Start"),
                end: t("End"),
                allDay: t("All day"),
                timeZone: t("Time zone"),
                seconds: t("Seconds"),
                clear: t("Clear"),
                close: t("Close"),
                chooseYear: t("Choose year"),
                showOptions: t("Show options"),
                noTimeZone: t("No time zone found"),
            }}
            endAdornment={<FieldFocusingUsers focusing={focusingUsers} />}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldDateRangeDefault.labelPlacement = "inherit" as const;

export default FieldDateRangeDefault;
