import type { DisplayLabelMode, FieldDisplayVariant, IFieldPhone, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Link, Typography } from '@mui/material';
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldPhoneDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldPhoneDefault(props: IFieldsDisplayWidgetProps<string, IFieldPhone, IFieldWidget<IFieldPhoneDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = typeof value === 'string' && value.length > 0;

    // Legacy un-normalized values render as stored; E.164 gets pretty spacing.
    const parsed = hasValue ? parsePhoneNumberFromString(value) : undefined;
    const text = parsed ? parsed.formatInternational() : value;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldPhoneDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {hasValue && <Link href={`tel:${parsed ? parsed.number : value}`} underline="hover">{text}</Link>}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldPhoneDefault;
