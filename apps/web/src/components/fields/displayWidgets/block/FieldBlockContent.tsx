import type { DisplayLabelMode, IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import HtmlComment from '../../../../utils/HtmlComment';
import { useAtomValue } from 'jotai';
import { displayStateAtom } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldBlockContentWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldBlockContent(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts } = useAtomValue(displayStateAtom);
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value && Object.keys(value).some((k) => !k.startsWith('_'));

    return (
        <div>
            <HtmlComment text={`Display Widget: FieldBlockContent ${field._hid.toString()} `} />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <DisplayFieldsLayer schema={field.fields} values={value} layouts={layouts} layoutElementId={field._hid} />
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldBlockContent;
