import type { DisplayLabelMode, FieldDisplayVariant, IFieldPercentage, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldPercentageDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldPercentageDefault(props: IFieldsDisplayWidgetProps<number, IFieldPercentage, IFieldWidget<IFieldPercentageDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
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
                <Typography variant={effectiveVariant} component="span">
                    {hasValue && new Intl.NumberFormat(navigator.language, { style: "percent", maximumFractionDigits: 4 }).format(value)}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldPercentageDefault;
