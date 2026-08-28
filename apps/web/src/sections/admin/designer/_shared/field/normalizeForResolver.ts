import type { IField, IFieldWidget, ISchema, IValues } from 'herp-types';

/**
 * P4 (Live-Overlay variant): walk a Form / Display / Entity / Field
 * payload and COLLECT every embedded `IField` / `IFieldWidget` into two
 * arrays. The tree shape itself is NOT rewritten — downstream consumers
 * (FormDesignerInner.fieldsByHid, render-layer widgets) keep iterating
 * the embedded shape they always have.
 *
 * The collected lists feed the `<FieldResolverProvider>` map so
 * `useResolvedField(hid)` finds the latest snapshot whenever the
 * change-set / savedSnapshot don't carry an entry — important for the
 * lazy fetch fallback and for sub-fields whose embedded copy goes stale
 * after edits that the runtime widget hasn't yet observed.
 *
 * Walked positions:
 *   - `entity.fields[name]`        (top-level schema)
 *   - `field.fields[name]`         (FieldDocument / FieldBlock)
 *   - `field.items`                (FieldMultiple)
 *   - `field.defaultInputWidget`   (any field)
 *   - `field.defaultDisplayWidget` (any field)
 */

export interface NormalizeResult<T> {
    /** The input tree returned unchanged — the walker doesn't transform. */
    value: T;
    /** Unique embedded fields discovered in the tree, keyed by `_hid`. */
    fields: IField[];
    /** Unique embedded widgets discovered in the tree, keyed by `_hid`. */
    widgets: IFieldWidget[];
}

function isEmbeddedField(value: unknown): value is IField {
    return !!value
        && typeof value === 'object'
        && '_hid' in value
        && 'fieldType' in value
        && typeof (value as { _hid?: unknown })._hid === 'string';
}

function isEmbeddedWidget(value: unknown): value is IFieldWidget {
    return !!value
        && typeof value === 'object'
        && '_hid' in value
        && 'widgetType' in value
        && typeof (value as { _hid?: unknown })._hid === 'string';
}

function walkField(
    field: IField,
    fields: Map<string, IField>,
    widgets: Map<string, IFieldWidget>,
): void {
    const hid = String(field._hid);
    if (fields.has(hid)) return; // already walked — short-circuit cycles
    fields.set(hid, field);

    if (isEmbeddedWidget(field.defaultInputWidget)) {
        const w = field.defaultInputWidget as IFieldWidget;
        widgets.set(String(w._hid), w);
    }
    if (isEmbeddedWidget(field.defaultDisplayWidget)) {
        const w = field.defaultDisplayWidget as IFieldWidget;
        widgets.set(String(w._hid), w);
    }

    const subSchema = (field as IField & { fields?: ISchema | Record<string, string> }).fields;
    if (subSchema && typeof subSchema === 'object') {
        for (const [key, val] of Object.entries(subSchema)) {
            // `_hid` is the reserved key of the schema-injected synthetic hid
            // field (unstable random hid per serialization) — never a real
            // sub-field, so it must not enter the resolver/baseline.
            if (key === '_hid') continue;
            if (isEmbeddedField(val)) walkField(val as IField, fields, widgets);
        }
    }

    const items = (field as IField & { items?: IField | string }).items;
    if (isEmbeddedField(items)) walkField(items as IField, fields, widgets);
}

/**
 * Walk a designer payload (Form / Display / Entity / Field) and collect
 * every embedded sub-field/widget for resolver-map hydration. The returned
 * `value` is the input passed through unchanged — Option B keeps the
 * embedded tree as the rendering source of truth, the resolver only
 * supplies fallback lookups + the change-set provides live overlay via
 * `useResolvedField`.
 */
export function normalizeForResolver<T extends IValues>(input: T): NormalizeResult<T> {
    const fields = new Map<string, IField>();
    const widgets = new Map<string, IFieldWidget>();

    const entity = (input as IValues & { entity?: IValues & { fields?: ISchema } }).entity;
    if (entity && typeof entity === 'object' && entity.fields && typeof entity.fields === 'object') {
        for (const val of Object.values(entity.fields)) {
            if (isEmbeddedField(val)) walkField(val as IField, fields, widgets);
        }
    } else if (isEmbeddedField(input)) {
        walkField(input as unknown as IField, fields, widgets);
    }

    return {
        value: input,
        fields: Array.from(fields.values()),
        widgets: Array.from(widgets.values()),
    };
}
