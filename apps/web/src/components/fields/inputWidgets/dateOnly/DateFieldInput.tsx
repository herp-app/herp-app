import type { FieldPath, IField, IFormFieldState } from 'herp-types';
import type { IFormOverrides } from '../../../forms/FormInterfaces';
import { DatePicker, DateTimePicker } from 'herp-ui';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import { useDatePickerLocale } from '../../../../utils/dateFormats';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file The herp-ui DatePicker as the date and date-only fields use it, built like
 * FieldStringDefault: label, required mark, description or error, the field's prefix and suffix,
 * presence avatars in the end adornment, the label placement (a left label row labels it) and the compact `strip` size, the
 * form override's hidden label and margin. The value is an ISO date ("2024-03-07" or null); the
 * picker reports only complete dates, so the widgets need no mask checks. The segment order follows
 * the translated `dateInputFormat` (useDatePickerLocale). With `time` it is the herp-ui
 * DateTimePicker instead, and the value is a local date time ("2024-03-07T14:30", no zone).
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

/** The time part of the input. */
export interface DateFieldInputTime {
    /** Minutes between two times, default 1. */
    minuteStep?: number;
}

interface Props {
    field: IField;
    /** The day shown as an ISO date, with `time` the local date time "YYYY-MM-DDTHH:mm", or null. */
    value: string | null;
    /** Called with a complete day (with `time` a complete local date time) or null. */
    onValueChange: (value: string | null) => void;
    /** Shows the time of day too. */
    time?: DateFieldInputTime;
    onFocus: () => void;
    onBlur: () => void;
    error?: string | null;
    errorShow?: boolean;
    disabled: boolean;
    focusingUsers?: IFormFieldState["focus"];
    overrides?: IFormOverrides;
    path: FieldPath;
}

export default function DateFieldInput(props: Props) {
    const t = useT();
    const locale = useDatePickerLocale();
    const { field, value, onValueChange, onFocus, onBlur, error, errorShow, disabled, focusingUsers, overrides, path, time } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();

    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || !!textFieldOverrides.props.hideLabel;
    const invalid = !!(errorShow && error);
    const helperText = invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    const shared = {
        id: getHid(field._hid),
        className: (label && !hideLabel ? labelledMarginClassName : marginClassName)[margin],
        label,
        hideLabel,
        size: compact ? "small" as const : undefined,
        required: !field.optional,
        locked: disabled,
        error: invalid,
        helperText,
        value,
        onValueChange,
        onFocus,
        onBlur,
        locale,
        chooseYearLabel: t("Choose year"),
        startAdornment: prefix,
        endAdornment: <>
            {suffix}
            <FieldFocusingUsers focusing={focusingUsers} />
        </>,
    };

    return time ? <DateTimePicker {...shared} minuteStep={time.minuteStep} /> : <DatePicker {...shared} />;
}
