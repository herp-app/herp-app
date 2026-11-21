import type { DisplayLabelMode, FieldDisplayVariant, IFieldKeyValue, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Text } from 'herp-ui';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { isNestedKeyValue, stringifyKeyValueScalar, toKeyValueEntries, type KeyValueMap } from './keyValueModel';
import styles from './FieldKeyValueDefault.module.css';

/**
 * @file Default display widget of a key-value field: every stored key with its value as a
 * definition list (muted key, value beside it, nested maps as indented rows), in the herp-ui text
 * style of the configured variant.
 */

interface IFieldKeyValueDefaultDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

interface IRowsProps {
    entries: Array<[string, unknown]>;
    variant: FieldDisplayVariant;
    t: (key: string) => string;
}

/** Text of a leaf value; booleans read as words, everything else via the shared model. */
function leafText(value: unknown, t: (key: string) => string): string {
    if (typeof value === 'boolean') return value ? t('Yes') : t('No');
    return stringifyKeyValueScalar(value);
}

/** Rows a nested value expands into: a map's entries, or a list's items keyed by index. */
function nestedEntries(value: unknown): Array<[string, unknown]> {
    if (Array.isArray(value)) return value.map((item, index): [string, unknown] => [String(index + 1), item]);
    return toKeyValueEntries(value);
}

/**
 * Definition-style rows: the key as a muted term, the value beside it. A
 * nested map or list of maps opens its own indented rows instead of collapsing
 * into `[object Object]`.
 */
function KeyValueRows({ entries, variant, t }: IRowsProps) {
    const textVariant = variant === 'default' ? 'body1' : variant;
    return (
        <dl className={styles.rows}>
            {entries.map(([key, entry]) => {
                const nested = isNestedKeyValue(entry);
                return (
                    <div key={key} className={styles.row}>
                        <Text component="dt" variant={textVariant} color="muted">
                            {key}
                        </Text>
                        <Text component="dd" variant={textVariant} className={styles.value}>
                            {nested
                                ? <KeyValueRows entries={nestedEntries(entry)} variant={variant} t={t} />
                                : leafText(entry, t)}
                        </Text>
                    </div>
                );
            })}
        </dl>
    );
}

/**
 * Default display widget for the `keyValue` field type — the read side of
 * `inputWidgets/keyValue/FieldKeyValueDefault`: every stored key with its value
 * as a definition list. An empty map shows no rows.
 */
function FieldKeyValueDefault(props: IFieldsDisplayWidgetProps<KeyValueMap | null | undefined, IFieldKeyValue, IFieldWidget<IFieldKeyValueDefaultDisplayWidgetConfiguration>>) {
    const t = useT();
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const labelMode = resolveDisplayLabel(widget, display);

    const entries = toKeyValueEntries(value);
    const hasValue = entries.length > 0;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldKeyValueDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && <KeyValueRows entries={entries} variant={variant} t={t} />}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldKeyValueDefault;
