import type { DisplayLabelMode, IFieldEnumeration, IFieldMultiple, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { enumerationItem } from 'herp-types';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { EnumerationChip } from './EnumerationChip';
import styles from './EnumerationChips.module.css';

/**
 * @file The "Tags" display of a multiple enumeration: each value as a herp-ui StatusChip in the colour
 * and with the icon of its item (the colour comes from the field's items, the widget holds none).
 */

interface IFieldEnumerationTagsWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldMultipleEnumerationTags(props: IFieldsDisplayWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const { value, field, display, widget: configuration } = props;
    const t = useT();
    const itemField = field.items as IFieldEnumeration;
    const labelMode = resolveDisplayLabel(configuration, display);

    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, 'items')) {
        return null;
    }

    // Only values the field still offers.
    const keys = (Array.isArray(value) ? value : []).filter((key) => enumerationItem(itemField, key) !== undefined);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldMultipleEnumerationTags" />
            <FieldDisplayLabel field={field} hasValue={keys.length > 0} mode={labelMode}>
                <span className={styles.chips}>
                    {keys.map((key) => <EnumerationChip key={key} field={itemField} itemKey={key} translate={t} />)}
                </span>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldMultipleEnumerationTags;
