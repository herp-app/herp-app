import type { DisplayLabelMode, FieldDisplayVariant, IFieldDateOnly, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a date-only field: the stored "YYYY-MM-DD" in the
 * viewer's locale, in the herp-ui text style of the configured variant.
 */

interface IFieldDateOnlyDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/** Locale-format "YYYY-MM-DD" WITHOUT timezone interpretation. */
export function formatDateOnly(value: string): string {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) return value;
    return new Intl.DateTimeFormat(navigator.language, { dateStyle: 'medium' }).format(new Date(year, month - 1, day));
}

function FieldDateOnlyDefault(props: IFieldsDisplayWidgetProps<string, IFieldDateOnly, IFieldWidget<IFieldDateOnlyDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = typeof value === 'string' && value.length > 0;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateOnlyDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {hasValue && formatDateOnly(value)}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateOnlyDefault;
