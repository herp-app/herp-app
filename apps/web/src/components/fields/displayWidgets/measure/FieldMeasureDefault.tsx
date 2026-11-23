import type { DisplayLabelMode, FieldDisplayVariant, IFieldEnumeration, IFieldMeasure, IFieldsDisplayWidgetProps, IFieldWidget, IMeasureValue, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useT } from '../../../translation/Translation';

/**
 * @file Default display widget of a measure field: amount and unit symbol (translated, "pc" reads
 * "Stk"), in the herp-ui text style of the configured variant.
 */

interface IFieldMeasureDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };

function FieldMeasureDefault(props: IFieldsDisplayWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IFieldMeasureDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const hasValue = value !== null && value !== undefined && value.amount !== undefined && value.amount !== null;
    const symbol = hasValue && value.unit
        ? (() => {
            const meta = field.fields?.unit?.itemsMeta?.[value.unit]?.symbol;
            return typeof meta === "string" ? t(meta) : value.unit;
        })()
        : "";

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMeasureDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {hasValue && `${value.amount} ${symbol}`.trim()}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMeasureDefault;
