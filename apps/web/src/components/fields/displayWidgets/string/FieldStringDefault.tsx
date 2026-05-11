import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldStringDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    maxLength?: number;
}

function FieldStringDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const maxLength = widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const valueStringified = value !== undefined && value !== null ? String(value).split('') : [];
    const fadeOutCharacter = 5;
    const valueToPrint = maxLength > 0 && valueStringified.length > maxLength
        ? valueStringified.slice(0, (maxLength - fadeOutCharacter)).join('')
        : valueStringified.join('');
    const lastCharacters = maxLength > 0 && valueStringified.length > maxLength
        ? valueStringified.slice((maxLength - fadeOutCharacter), maxLength).join('')
        : undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={!!value}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Typography variant={effectiveVariant} component="span">
                    {field?.options?.prefix && field.options.prefix}
                    {valueToPrint}
                    {lastCharacters && (
                        <Typography
                            variant={effectiveVariant}
                            component="span"
                            sx={{
                                maskImage: 'linear-gradient(to left, rgba(0, 0, 0, 0), rgba(0, 0, 0, 1))',
                            }}
                        >
                            {lastCharacters}
                        </Typography>
                    )}
                    {field?.options?.suffix && field.options.suffix}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringDefault;
