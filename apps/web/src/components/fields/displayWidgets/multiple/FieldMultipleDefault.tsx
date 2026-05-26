import type { DisplayLabelMode, FieldDisplayVariant, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldDisplay from '../../FieldDisplay';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldMultipleDefaultConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Field-specific: hide the inner item field's labels (cascaded via the
     *  nested FieldDisplay's `display.displayLabel`). */
    hideItemsLabel?: boolean;
    sortable?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldMultipleDefault(props: IFieldsDisplayWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);

    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, 'items')) {
        return null;
    }
    const items = Array.isArray(value) ? value : [];
    const hasValue = items.length > 0;

    // Cascade for nested item displays: an explicit widget setting (or the
    // display-level `hideItemLabels`) forces item labels off via the new
    // `displayLabel: 'disable'` cascade key. Otherwise let item widgets
    // resolve their own label modes against the parent display.
    const hideItems = widget?.configuration?.hideItemsLabel === true
        || display?.hideItemLabels === true;
    const childDisplay = hideItems
        ? { ...display, displayLabel: 'disable' as DisplayLabelMode }
        : display;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {items.map((val, index) => (
                    <FieldDisplay
                        key={index}
                        field={field.items}
                        display={childDisplay}
                        value={val}
                    />
                ))}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleDefault;
