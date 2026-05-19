import type { DisplayLabelMode, IField, IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import HtmlComment from '../../../../utils/HtmlComment';
import { useMemo } from 'react';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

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
        const variants = widget?.configuration?.variants;
        if (!variants || variants.length === 0) return field.fields;
        const overrides = new Map<string, string>();
        for (const v of variants) {
            if (v && v.element && v.widget) overrides.set(String(v.element), String(v.widget));
        }
        if (overrides.size === 0) return field.fields;
        const out: ISchema = {};
        for (const [key, sub] of Object.entries(field.fields)) {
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
    }, [widget?.configuration?.variants, field.fields]);

    return (
        <div>
            <HtmlComment text={`Display Widget: FieldBlockContent ${field._hid.toString()} `} />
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

export default FieldBlockContent;
