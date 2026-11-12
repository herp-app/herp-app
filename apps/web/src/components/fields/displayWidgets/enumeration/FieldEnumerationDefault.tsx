import type { DisplayLabelMode, FieldDisplayVariant, IFieldEnumeration, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { enumerationItemText } from '../../enumerationItemText';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of an enumeration field: the selected item's text in the
 * herp-ui text style of the configured variant.
 */

interface IFieldEnumerationDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldEnumerationDefault(props: IFieldsDisplayWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value && !!field.items?.[value];

    return (
        <div>
            <HtmlComment text="Display Widget: FieldEnumerationDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text variant={effectiveVariant} component="span">
                    {hasValue && enumerationItemText(field, value, t)}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldEnumerationDefault;
