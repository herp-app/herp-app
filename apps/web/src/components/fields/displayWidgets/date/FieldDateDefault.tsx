import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import { format as formatDate, isValid } from 'date-fns';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useDateTimeFormat } from '../../../../utils/dateFormats';

interface IFieldDateDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    /** date-fns format string, e.g. `dd.MM.yyyy`, `yyyy-MM-dd HH:mm`; unset = the translated `dateTimeFormat`. */
    format?: string;
}

function FieldDateDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldDateDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const dateTimeFormat = useDateTimeFormat();
    const date = value ? new Date(value) : undefined;
    const valid = !!date && isValid(date);

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const fmt = widget?.configuration?.format || dateTimeFormat;

    let formatted = '';
    if (valid) {
        // An invalid format token throws in date-fns — fall back to ISO.
        try { formatted = formatDate(date as Date, fmt); }
        catch { formatted = (date as Date).toISOString(); }
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={valid}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {field?.options?.prefix && field.options.prefix}
                    {formatted}
                    {field?.options?.suffix && field.options.suffix}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateDefault;
