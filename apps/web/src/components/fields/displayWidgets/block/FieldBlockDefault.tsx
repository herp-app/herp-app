import type { DisplayLabelMode, IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Default display widget of a block field: the label of the selected block, in the
 * herp-ui body text style.
 */

interface IFieldBlockDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldBlockDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const selectedKey = value ? Object.keys(value).filter((item) => !item.startsWith('_'))[0] : undefined;
    const hasValue = !!selectedKey;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldBlockDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Text variant="body1" component="span">
                    {hasValue && <T>{field.fields[selectedKey]?.label ? field.fields[selectedKey].label : selectedKey}</T>}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldBlockDefault;
