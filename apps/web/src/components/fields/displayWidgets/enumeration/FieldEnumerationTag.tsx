import type { DisplayLabelMode, IFieldEnumeration, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { enumerationItem } from 'herp-types';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { EnumerationChip } from './EnumerationChip';

/**
 * @file The "Tag" display of a single enumeration value (a status, e.g. a lifecycle): the value as a
 * herp-ui StatusChip in the colour and with the icon of its item; nothing for an empty or unknown value.
 */

interface IFieldEnumerationTagWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldEnumerationTag(props: IFieldsDisplayWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationTagWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = typeof value === 'string' && enumerationItem(field, value) !== undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldEnumerationTag" />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && <EnumerationChip field={field} itemKey={value} translate={t} />}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldEnumerationTag;
