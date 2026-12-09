import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { useContext } from 'react';
import { DataViewContext, FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import styles from './FieldStringDefault.module.css';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default display widget of a string field: the value with the field's prefix and suffix, in
 * the herp-ui text style of the configured variant; past `maxLength` the last characters fade out.
 * In a table cell a long text is held to two lines, its full wording as the hover title; elsewhere
 * the line breaks of a multi-line text stay.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldStringDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
    maxLength?: number;
}

function FieldStringDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { prefix, suffix } = useFieldAffixes(field);

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const maxLength = widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);
    const tableCell = useContext(DataViewContext);

    const valueStringified = value !== undefined && value !== null ? String(value).split('') : [];
    const fadeOutCharacter = 5;
    const valueToPrint = maxLength > 0 && valueStringified.length > maxLength
        ? valueStringified.slice(0, (maxLength - fadeOutCharacter)).join('')
        : valueStringified.join('');
    const lastCharacters = maxLength > 0 && valueStringified.length > maxLength
        ? valueStringified.slice((maxLength - fadeOutCharacter), maxLength).join('')
        : undefined;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={!!value}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Text
                    variant={effectiveVariant}
                    component="span"
                    className={tableCell ? styles.clamp : styles.lines}
                    data-clamp={tableCell || undefined}
                    data-lines={!tableCell || undefined}
                    title={tableCell && value ? String(value) : undefined}
                >
                    {prefix}
                    {valueToPrint}
                    {lastCharacters && (
                        <span className={styles.fadeOut}>
                            {lastCharacters}
                        </span>
                    )}
                    {suffix}
                </Text>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringDefault;
