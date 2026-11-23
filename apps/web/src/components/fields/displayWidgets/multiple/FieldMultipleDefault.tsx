import type { DisplayLabelMode, FieldDisplayVariant, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldDisplay from '../../FieldDisplay';
import { DataViewContext, FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { useContext } from 'react';
import styles from './FieldMultipleDefault.module.css';

/**
 * @file The default display widget of a list field: its entries one below the other, each with the
 * display widget of the item field. The entries form a list with a gap between them, so a
 * multi-line entry (an address) is told apart from the next one; in a data view (table cell) the
 * entries stay tight.
 */

interface IFieldMultipleDefaultConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Field-specific: hide the inner item field's labels (cascaded via the
     *  nested FieldDisplay's `display.displayLabel`). */
    hideItemsLabel?: boolean;
    sortable?: boolean;
    variant?: FieldDisplayVariant;
    /** Override the display widget used for each item (FieldWidget hid or object).
     *  Empty → each item falls back to its own default display widget. */
    itemWidget?: IFieldWidget | string;
}

function FieldMultipleDefault(props: IFieldsDisplayWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const dataView = useContext(DataViewContext);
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

    // Per-item display-widget override. When set, every item renders with it;
    // when empty, FieldDisplay falls back to the item's own default widget.
    // FieldDisplay resolves a hid string itself, so the narrower prop type is fine.
    const itemWidget = widget?.configuration?.itemWidget as IFieldWidget | undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && (
                    <div role="list" className={styles.items} data-dense={dataView ? '' : undefined}>
                        {items.map((val, index) => (
                            <div role="listitem" key={index}>
                                <FieldDisplay
                                    field={field.items}
                                    display={childDisplay}
                                    value={val}
                                    widget={itemWidget}
                                />
                            </div>
                        ))}
                    </div>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleDefault;
