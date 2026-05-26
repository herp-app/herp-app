import type { DisplayLabelMode, FieldDisplayVariant, IFieldEnumeration, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldEnumerationDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldEnumerationDefault(props: IFieldsDisplayWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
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
                <Typography variant={effectiveVariant} component="span">
                    {hasValue && <T>{field.items[value]}</T>}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldEnumerationDefault;
