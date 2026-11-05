import type { DisplayLabelMode, FieldDisplayVariant, IFieldSecret, IFieldsDisplayWidgetProps, IFieldWidget, ISecretStatusValue, IValues } from 'herp-types';
import { isSecretStatusValue } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a secret field: whether a value is stored. The value itself
 * never reaches the web.
 */

interface IFieldSecretDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

function FieldSecretDefault(props: IFieldsDisplayWidgetProps<ISecretStatusValue, IFieldSecret, IFieldWidget<IFieldSecretDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const status = isSecretStatusValue(value) ? value.$secretStatus : undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldSecretDefault " />
            <FieldDisplayLabel field={field} hasValue={!!status} mode={labelMode} inlineVariant={effectiveVariant}>
                <Typography variant={effectiveVariant} component="span" color={status === 'unreadable' ? 'error' : undefined}>
                    {status === 'set' && <>•••••••• </>}
                    {status === 'unreadable' && <T>Stored, but unreadable</T>}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldSecretDefault;
