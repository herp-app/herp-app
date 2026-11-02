import type { DisplayLabelMode, IField, IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import HtmlComment from '../../../../utils/HtmlComment';
import { useMemo } from 'react';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { getHid } from '../../../../utils/helper';

/**
 * @file Display widget `FieldBlockContent`: renders a block field's variant with its fields, honouring
 * per-variant display-widget overrides.
 */

interface IFieldBlockContentWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    /** Per-variant display-widget override. See
     *  `apps/api/src/system/fieldWidgets/widgetTypes/block/DisplayBlockContent.ts`. */
    variants?: Array<{ element: string; widget: string }>;
}

function FieldBlockContent(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const hasValue = !!value && Object.keys(value).some((k) => !k.startsWith('_'));

    // Inject the per-variant widget overrides into each variant's
    // `defaultDisplayWidget` so DisplayFieldsLayer → FieldDisplay routes
    // to the override widget when one is configured. Variants without an
    // override keep their own default.
    const effectiveFields = useMemo<ISchema>(() => {
        // Defensive: this is the BLOCK content widget. If it's mis-assigned to a
        // non-block field (e.g. a `multiple` field, which has `items` not
        // `fields`), or arrives without `fields` (shallow populate / bare hid ref
        // / mid-fetch tick), `field.fields` is undefined and Object.entries would
        // crash the whole subtree — degrade to an empty schema instead, like
        // FieldDisplay's guard for incomplete field descriptors.
        const fields = field.fields as ISchema | undefined;
        if (!fields || typeof fields !== 'object') return {};
        // A block holds exactly ONE active variant — the key present in `value`.
        // Render only that variant's field; the other variants don't exist in
        // the document and must not show (empty label boxes otherwise).
        const activeKeys = value && typeof value === 'object'
            ? Object.keys(value).filter((k) => !k.startsWith('_') && k in fields)
            : [];
        const overrides = new Map<string, string>();
        const variants = widget?.configuration?.variants;
        if (variants) {
            for (const v of variants) {
                if (v && v.element && v.widget) overrides.set(String(v.element), String(v.widget));
            }
        }
        const out: ISchema = {};
        for (const key of activeKeys) {
            const sub = fields[key];
            if (!sub || typeof sub !== 'object' || !('_hid' in sub)) {
                out[key] = sub as IField;
                continue;
            }
            const override = overrides.get(String((sub as IField)._hid));
            out[key] = override
                ? ({ ...sub, defaultDisplayWidget: override } as unknown as IField)
                : (sub as IField);
        }
        return out;
    }, [widget?.configuration?.variants, field.fields, value]);

    return (
        <div>
            <HtmlComment text={`Display Widget: FieldBlockContent ${getHid(field._hid)} `} />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {/* Intentionally no `layouts` prop — `for`-removal collapsed each
                    display to a single layouts entry, so inheriting the outer
                    `displayStateAtom.layouts` here would re-render the host
                    display's main layout INSIDE the block (its slots reference
                    sibling fields, never the block's variants → empty slots).
                    The block stacks its variants; only the active variant has a
                    value and renders content via its (possibly overridden)
                    default display widget. */}
                <DisplayFieldsLayer schema={effectiveFields} values={value} layoutElementId={field._hid} />
            </FieldDisplayLabel>
        </div>
    );
}

// Renders the selected variant through a Display layout — not a value that
// fits a single line. See `rendersDocument` in the display-widget registry.
FieldBlockContent.rendersDocument = true;
// A whole document does not fit a label column: its label stays on top under a `left` proposal.
FieldBlockContent.labelPlacement = 'top' as const;

export default FieldBlockContent;
