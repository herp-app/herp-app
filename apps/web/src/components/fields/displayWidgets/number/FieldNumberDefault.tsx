import type { DisplayLabelMode, FieldDisplayVariant, IFieldNumber, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default display widget of a number field: the value with the field's prefix and
 * suffix, in the herp-ui text style of the configured variant.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldNumberDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldNumberDefault(props: IFieldsDisplayWidgetProps<string, IFieldNumber, IFieldWidget<IFieldNumberDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { prefix, suffix } = useFieldAffixes(field);

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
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
                <Text variant={effectiveVariant} component="span">
                    {prefix}
                    {value !== undefined && value !== null ? String(value) : ''}
                    {suffix}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldNumberDefault;
