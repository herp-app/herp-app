import type { DisplayLabelMode, FieldDisplayVariant, IFieldDynamicDocumentSchema, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a dynamic-document schema field: the labels of the
 * schema's own entries as one comma-separated line in the herp-ui text style of the configured variant.
 */

interface IConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/**
 * Displays a record-authored schema as the list of field labels it defines —
 * deliberately the record's OWN entries only (the effective schema incl.
 * inheritance is a per-record server resolution, too heavy for a list cell).
 */
function FieldDynamicDocumentSchemaDefault(props: IFieldsDisplayWidgetProps<ISchema | undefined, IFieldDynamicDocumentSchema, IFieldWidget<IConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const labels = Object.entries(value ?? {})
        .filter(([key]) => key !== '_hid')
        .map(([key, entry]) => (entry as { label?: string } | undefined)?.label ?? key);
    const hasValue = labels.length > 0;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDynamicDocumentSchemaDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {labels.map((label, index) => <span key={label}>
                        {index > 0 && ', '}
                        <T>{label}</T>
                    </span>)}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDynamicDocumentSchemaDefault;
