import type { DisplayLabelMode, IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import HtmlComment from '../../../../utils/HtmlComment';
import { useAtomValue } from 'jotai';
import { displayStateAtom } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDocumentContentWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldDocumentContent(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts } = useAtomValue(displayStateAtom);
    const labelMode = resolveDisplayLabel(widget, display);

    if (typeof value !== 'object') {
        return null;
    }
    const hasValue = !!value && Object.keys(value).some((k) => !k.startsWith('_'));

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDocumentContent" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <DisplayFieldsLayer schema={field.fields} values={value} layouts={layouts} layoutElementId={field._hid} />
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDocumentContent;
