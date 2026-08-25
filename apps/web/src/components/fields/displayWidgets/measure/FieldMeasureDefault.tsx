import type { DisplayLabelMode, FieldDisplayVariant, IFieldEnumeration, IFieldMeasure, IFieldsDisplayWidgetProps, IFieldWidget, IMeasureValue, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldMeasureDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };

function FieldMeasureDefault(props: IFieldsDisplayWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IFieldMeasureDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const hasValue = value !== null && value !== undefined && value.amount !== undefined && value.amount !== null;
    const symbol = hasValue && value.unit
        ? (() => {
            const meta = field.fields?.unit?.itemsMeta?.[value.unit]?.symbol;
            return typeof meta === "string" ? meta : value.unit;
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
                <Typography variant={effectiveVariant} component="span">
                    {hasValue && `${value.amount} ${symbol}`.trim()}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMeasureDefault;
