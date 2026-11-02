import type { DisplayLabelMode, FieldDisplayVariant, IField, IFieldDynamicDocumentValues, IFieldsDisplayDefaultConfiguration, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { parseContentHid } from 'herp-types';
import { Typography } from '@mui/material';
import { Box } from '@mui/system';
import { useAtomValue } from 'jotai';
import HtmlComment from '../../../../utils/HtmlComment';
import T, { useT } from '../../../translation/Translation';
import { displayStateAtom } from '../../../displays/DisplayContext';
import FieldDisplay from '../../FieldDisplay';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default display widget of a dynamic-document values field: shows the stored attributes in the
 * order and with the labels of the source record's effective schema.
 */

interface IConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/** One-line rendering of a single entry value; hids and scalars stay raw. */
function stringifyEntryValue(value: unknown, t: (key: string) => string): string {
    if (typeof value === 'boolean') return value ? t('Yes') : t('No');
    if (Array.isArray(value)) {
        // A repeatable group renders as its entry count — the entries are
        // records of their own and belong on a detail view, not in a line.
        if (value.some((entry) => entry !== null && typeof entry === 'object')) {
            return `${value.length} ×`;
        }
        return value.map((entry) => String(entry)).join(', ');
    }
    return String(value);
}

/** An entry without anything to show: unset, or a cleared list (e.g. no files). */
function isEmptyEntry(value: unknown): boolean {
    return value === undefined || value === null || (Array.isArray(value) && value.length === 0);
}

/** A resolved schema entry the field dispatch can work with. */
function isRenderableField(entry: unknown): entry is IField {
    return entry !== null && typeof entry === 'object' && typeof (entry as { fieldType?: unknown }).fieldType === 'string';
}

/**
 * Display keys in the order of the resolved schema (the authored order),
 * followed by stored keys the schema no longer knows — those still belong to
 * the record and must not vanish silently.
 */
function orderEntryKeys(value: Record<string, unknown>, schema: ISchema | undefined): Array<string> {
    const stored = Object.keys(value).filter((key) => key !== '_hid' && !isEmptyEntry(value[key]));
    if (!schema) return stored;
    const known = Object.keys(schema).filter((key) => stored.includes(key));
    const orphaned = stored.filter((key) => !(key in schema));
    return [...known, ...orphaned];
}

/**
 * Displays stored dynamic values one entry per line. Each entry renders
 * through the regular field dispatch (`FieldDisplay`) with the entry's field
 * from the effective schema of the record the sibling reference points at —
 * the same server resolution the input widget uses, read from the surrounding
 * DisplayProvider's host values (a table row and a full display both provide
 * them). So measures show their unit symbol, references and assets resolve
 * their hids, lists render as tiles. Until that schema is resolved (or for a
 * key it no longer contains) the raw value stands in as text, so stored
 * records stay readable.
 */
function FieldDynamicDocumentValuesDefault(props: IFieldsDisplayWidgetProps<IValues | undefined, IFieldDynamicDocumentValues, IFieldWidget<IConfiguration>>) {
    const t = useT();
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const { values: hostValues } = useAtomValue(displayStateAtom);
    const source = field.schemaSource;
    const sourceHid = source ? getHid(hostValues?.[source.referenceField]) : '';
    const sourceRef = parseContentHid(sourceHid);
    const { data: resolved } = useConfiguration<{ schema: ISchema }>(
        sourceHid && sourceRef?.bundle && sourceRef.entity && source
            ? `/content/${sourceRef.bundle}/${sourceRef.entity}/${sourceHid}/schema/${source.schemaField}`
            : undefined,
    );
    const schema = resolved?.schema;

    const values: Record<string, unknown> = value ?? {};
    const keys = orderEntryKeys(values, schema);
    const hasValue = keys.length > 0;

    // Every entry is one "Label: value" line — its own label inline, no box
    // framing, so the block reads like the definition list it replaced.
    const entryDisplay: IFieldsDisplayDefaultConfiguration = {
        ...display,
        displayLabel: 'inline',
        fieldDesign: 'none',
    };

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDynamicDocumentValuesDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <Box>
                    {keys.map((key) => {
                        const entryValue = values[key];
                        const entryField = schema?.[key];
                        if (isRenderableField(entryField)) {
                            // FieldDisplay resolves an embedded widget object or a
                            // hid itself, so the narrower prop type is fine.
                            const entryWidget = entryField.defaultDisplayWidget as IFieldWidget | undefined;
                            return (
                                <Box key={key}>
                                    <FieldDisplay
                                        field={entryField}
                                        display={entryDisplay}
                                        value={entryValue}
                                        widget={entryWidget}
                                    />
                                </Box>
                            );
                        }
                        const label = (entryField as { label?: string } | undefined)?.label ?? key;
                        return <Typography key={key} variant={effectiveVariant} component="div">
                            <T>{label}</T>: {stringifyEntryValue(entryValue, t)}
                        </Typography>;
                    })}
                </Box>
            </FieldDisplayLabel>
        </div>
    );
}

// An attribute list does not fit a label column: its label stays on top under a `left` proposal.
FieldDynamicDocumentValuesDefault.labelPlacement = 'top' as const;

export default FieldDynamicDocumentValuesDefault;
