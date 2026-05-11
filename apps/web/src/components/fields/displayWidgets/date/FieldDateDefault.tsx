import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDateDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldDateDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldDateDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const date = value ? new Date(value) : undefined;

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={!!value && !!date}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {field?.options?.prefix && field.options.prefix}
                    {date && (
                        <T replace={{
                            '$year': date.getFullYear(),
                            '$month': ('0' + (date.getMonth() + 1)).slice(-2),
                            '$day': ('0' + date.getDate()).slice(-2),
                            '$hour': ('0' + date.getHours()).slice(-2),
                            '$minutes': ('0' + date.getMinutes()).slice(-2),
                            '$seconds': ('0' + date.getSeconds()).slice(-2),
                        }}>
                            $year-$month-$day at $hour:$minutes:$seconds
                        </T>
                    )}
                    {field?.options?.suffix && field.options.suffix}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateDefault;
