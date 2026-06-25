import type { IField, ISchema } from 'herp-types';

/**
 * Inject per-variant input-widget overrides (from a block input widget's
 * `configuration.variants[]`) into the block's fields: each variant whose hid
 * has an override gets its `defaultInputWidget` swapped to the override widget,
 * so the active variant is edited with the overridden widget instead of its own
 * default. Mirrors the display-side `FieldBlockContent`. Variants without an
 * override keep their own default widget.
 */
export function applyBlockVariantInputWidgets(
    fields: ISchema | undefined,
    variants: Array<{ element?: string; widget?: string }> | undefined,
): ISchema {
    if (!fields || typeof fields !== 'object') return fields ?? {};
    if (!variants || variants.length === 0) return fields;
    const overrides = new Map<string, string>();
    for (const v of variants) {
        if (v && v.element && v.widget) overrides.set(String(v.element), String(v.widget));
    }
    if (overrides.size === 0) return fields;
    const out: ISchema = {};
    for (const [key, sub] of Object.entries(fields)) {
        if (!sub || typeof sub !== 'object' || !('_hid' in sub)) {
            out[key] = sub as IField;
            continue;
        }
        const override = overrides.get(String((sub as IField)._hid));
        out[key] = override
            ? ({ ...sub, defaultInputWidget: override } as unknown as IField)
            : (sub as IField);
    }
    return out;
}
