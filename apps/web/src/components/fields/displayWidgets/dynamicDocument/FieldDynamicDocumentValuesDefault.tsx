import type { DisplayLabelMode, FieldDisplayVariant, IFieldDynamicDocumentValues, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import { Box } from '@mui/system';
import { useAtomValue } from 'jotai';
import HtmlComment from '../../../../utils/HtmlComment';
import T, { useT } from '../../../translation/Translation';
import { displayStateAtom } from '../../../displays/DisplayContext';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';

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

/**
 * Displays stored dynamic values as "label: value" lines. Labels come from the
 * effective schema of the record the sibling reference points at — the same
 * server resolution the input widget uses, read from the surrounding
 * DisplayProvider's host values (a table row and a full display both provide
 * them). Without a resolvable source the keys stand in, so stored records
 * stay readable.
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
    const [, sourceBundle, sourceEntity] = (sourceHid.split('.')[0] ?? '').split('__');
    const { data: resolved } = useConfiguration<{ schema: ISchema }>(
        sourceHid && sourceBundle && sourceEntity && source
            ? `/content/${sourceBundle}/${sourceEntity}/${sourceHid}/schema/${source.schemaField}`
            : undefined,
    );

    const entries = Object.entries(value ?? {})
        .filter(([key, entryValue]) => key !== '_hid' && entryValue !== undefined && entryValue !== null);
    const hasValue = entries.length > 0;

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
                    {entries.map(([key, entryValue]) => {
                        const label = (resolved?.schema?.[key] as { label?: string } | undefined)?.label ?? key;
                        return <Typography key={key} variant={effectiveVariant} component="div">
                            <T>{label}</T>: {stringifyEntryValue(entryValue, t)}
                        </Typography>;
                    })}
                </Box>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDynamicDocumentValuesDefault;
