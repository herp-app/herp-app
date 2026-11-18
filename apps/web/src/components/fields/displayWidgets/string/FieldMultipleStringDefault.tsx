import type { DisplayLabelMode, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a multiple string field: all values as one
 * comma-separated line in the herp-ui body text style.
 */

interface IFieldMultipleStringDefaultConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldMultipleStringDefault(props: IFieldsDisplayWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldMultipleStringDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);

    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, 'items')) {
        return null;
    }
    const items = Array.isArray(value) ? value : [];
    const hasValue = items.length > 0;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleStringDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Text variant="body1">
                    {items.map((val, index) => val + (index < items.length - 1 ? ', ' : ''))}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleStringDefault;
