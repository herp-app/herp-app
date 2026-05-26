import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import Icon from '../../../../ui/Icon';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldStringIconDisplayConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldStringIcon(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringIconDisplayConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringIcon" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && <Icon>{value}</Icon>}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringIcon;
