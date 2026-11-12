import type { DisplayLabelMode, FieldDisplayVariant, IFieldPercentage, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a percentage field: the value formatted as a percentage in
 * the viewer's locale, in the herp-ui text style of the configured variant.
 */

interface IFieldPercentageDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldPercentageDefault(props: IFieldsDisplayWidgetProps<number, IFieldPercentage, IFieldWidget<IFieldPercentageDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = value !== null && value !== undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldPercentageDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {hasValue && new Intl.NumberFormat(navigator.language, { style: "percent", maximumFractionDigits: 4 }).format(value)}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldPercentageDefault;
