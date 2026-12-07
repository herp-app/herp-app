import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { isValid } from 'date-fns';
import type { DateDisplayMode } from '../../../../utils/dateDisplayMode';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import ToggleableDate from '../../../dates/ToggleableDate';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default display widget of a date field: the date with the field's prefix and suffix, which may
 * hold context pills (useFieldAffixes resolves them).
 */

interface IFieldDateDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** date-fns format string, e.g. `dd.MM.yyyy`, `yyyy-MM-dd HH:mm`; unset = the translated `dateTimeFormat`. */
    format?: string;
    /** What shows until the user switches: the exact timestamp (default) or "5 minutes ago". */
    defaultMode?: DateDisplayMode;
}

/**
 * The date display widget: exact timestamp or relative distance, the other form in the
 * tooltip, a click swaps them. The choice is remembered per widget hid, so switching this
 * widget never changes another — also inside a view table, where the click stays
 * with the date instead of opening the row.
 */
function FieldDateDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldDateDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const date = value ? new Date(value) : undefined;
    const valid = !!date && isValid(date);

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const defaultMode: DateDisplayMode = widget?.configuration?.defaultMode === 'relative' ? 'relative' : 'absolute';
    const storageKey = widget?._hid ? getHid(widget._hid) : undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={valid}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                {valid && (
                    <ToggleableDate
                        date={date as Date}
                        storageKey={storageKey || undefined}
                        defaultMode={defaultMode}
                        format={widget?.configuration?.format}
                        variant={effectiveVariant}
                        prefix={prefix}
                        suffix={suffix}
                    />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateDefault;
