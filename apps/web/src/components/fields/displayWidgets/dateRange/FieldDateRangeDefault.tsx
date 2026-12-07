import type { DisplayLabelMode, FieldDisplayVariant, IDateRangeValue, IFieldDateRange, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text, Tooltip } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { useDateInputFormat, useDatePickerLocale } from '../../../../utils/dateFormats';
import { useDisplayTimeZone } from '../../../../utils/displayTimeZone';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { dateRangeText, eventZoneText } from './dateRangeText';
import styles from './FieldDateRangeDefault.module.css';

/**
 * @file Default display widget of a date range field: the range in the display zone and the
 * user's locale, on one line. Without a configured format it is the Intl range text, which
 * shortens a range on the same day. A format (date-fns pattern) gives "a – b", an all-day value
 * uses its date part. An all-day value never converts. When the zone of a timed value differs
 * from the display zone, the tooltip shows the range in the zone of the event.
 */

interface IFieldDateRangeDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** date-fns pattern for both ends. Empty means the Intl range text of the locale. */
    format?: string;
}

function FieldDateRangeDefault(props: IFieldsDisplayWidgetProps<IDateRangeValue | undefined, IFieldDateRange, IFieldWidget<IFieldDateRangeDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const displayZone = useDisplayTimeZone();
    const locale = useDatePickerLocale();
    const { inputFormat } = useDateInputFormat();
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const options = { displayZone, locale, pattern: widget?.configuration?.format, datePattern: inputFormat };
    const text = dateRangeText(value, options);
    const hasValue = text !== '';

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateRangeDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Tooltip title={hasValue ? eventZoneText(value, options) : undefined} placement="top">
                    <Text variant={effectiveVariant} component="span" className={styles.range} data-date-range="">
                        {text}
                    </Text>
                </Tooltip>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateRangeDefault;
