import type { DisplayLabelMode, FieldDisplayVariant, IFieldNumber, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldNumberDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldNumberDefault(props: IFieldsDisplayWidgetProps<string, IFieldNumber, IFieldWidget<IFieldNumberDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldNumberDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={value !== undefined && value !== null && value !== ''}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {field?.options?.prefix && field.options.prefix}
                    {value !== undefined && value !== null ? String(value) : ''}
                    {field?.options?.suffix && field.options.suffix}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldNumberDefault;
