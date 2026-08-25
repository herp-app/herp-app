import type { DisplayLabelMode, FieldDisplayVariant, IFieldEnumeration, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { enumerationItemText } from '../../enumerationItemText';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldEnumerationDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldEnumerationDefault(props: IFieldsDisplayWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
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
                    {hasValue && enumerationItemText(field, value, t)}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldEnumerationDefault;
