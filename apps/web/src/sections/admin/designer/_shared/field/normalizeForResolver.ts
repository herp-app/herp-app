import type { IField, IFieldWidget, ISchema, IValues } from 'herp-types';

/**
 * Walk an embedded designer payload (form/display/entity/field) and produce
 * two things:
 *
 *   1. A list of every embedded `IField` / `IFieldWidget` found anywhere in
 *      the tree, deduplicated by `_hid`. Callers register these into
 *      `<FieldResolverProvider>` so render sites can resolve them by hid.
 *   2. A "flattened" clone where every embedded sub-field is replaced by
 *      its `_hid` string. Designer-side reads (canvas placements, palette,
 *      structure modal, etc.) then walk hid-strings only and ask the
 *      resolver for the live data — which means a `field:update` from
 *      FieldEdit propagates everywhere immediately, no stale embedded
 *      copies anywhere.
 *
 * Coverage at every embedded position:
 *   - `entity.fields[name]`          (top-level schema)
 *   - `field.fields[name]`           (FieldDocument / FieldBlock)
 *   - `field.items`                  (FieldMultiple)
 *   - `field.defaultInputWidget`     (any field)
 *   - `field.defaultDisplayWidget`   (any field)
 *
 * Nested widgets are also walked — a widget's `configuration.layout.slots`
 * (used by FieldDocumentDefault for sub-document layouts) carries field
 * references that may already be hid-strings; nothing to extract there.
 *
 * Inputs are NOT mutated; a new object/array is returned wherever the
 * embedded shape was replaced.
 */

export interface NormalizeResult<T> {
    /** Tree with every embedded IField/IFieldWidget replaced by its hid. */
    value: T;
    /** Unique fields registered into the resolver, keyed by `_hid`. */
    fields: IField[];
    /** Unique widgets registered into the resolver, keyed by `_hid`. */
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

/** Internal walker — `fields` / `widgets` accumulators are mutated by hid. */
function walkField(
    field: IField,
    fields: Map<string, IField>,
    widgets: Map<string, IFieldWidget>,
): IField {
    const hid = String(field._hid);
    // De-dupe: if we've already seen this hid, the prior entry wins. Two
    // embeds of the same hid in one payload are assumed identical; if they
    // differ the difference is a backend-populate inconsistency that the
    // resolver can't reconcile here.
    if (fields.has(hid)) return fields.get(hid)!;

    let out: IField = field;

    // defaultInputWidget — hid string or embedded widget. `IField` types
    // it as `IFieldWidget`, but the designer accepts both shapes; once
    // normalized the value is a hid string, with the resolver supplying
    // the full widget object on demand.
    if (isEmbeddedWidget(out.defaultInputWidget)) {
        const w = out.defaultInputWidget as IFieldWidget;
        widgets.set(String(w._hid), w);
        out = { ...out, defaultInputWidget: String(w._hid) as unknown as IFieldWidget };
    }
    if (isEmbeddedWidget(out.defaultDisplayWidget)) {
        const w = out.defaultDisplayWidget as IFieldWidget;
        widgets.set(String(w._hid), w);
        out = { ...out, defaultDisplayWidget: String(w._hid) as unknown as IFieldWidget };
    }

    // fields — Record<schemaKey, IField | hidString> on Document/Block (and
    // Entity at the top-level via `entity.fields`).
    const subSchema = (out as IField & { fields?: ISchema | Record<string, string> }).fields;
    if (subSchema && typeof subSchema === 'object') {
        const replaced: Record<string, string> = {};
        let changed = false;
        for (const [key, val] of Object.entries(subSchema)) {
            if (isEmbeddedField(val)) {
                const walked = walkField(val as IField, fields, widgets);
                replaced[key] = String(walked._hid);
                changed = true;
            } else if (typeof val === 'string') {
                replaced[key] = val;
            } else {
                // Unknown shape — keep as-is via cast. Render layer will
                // surface a load error rather than silently drop.
                replaced[key] = val as unknown as string;
            }
        }
        if (changed) {
            out = { ...out, fields: replaced as unknown as ISchema } as IField;
        }
    }

    // items — single IField on FieldMultiple (or hidString).
    const items = (out as IField & { items?: IField | string }).items;
    if (isEmbeddedField(items)) {
        const walked = walkField(items as IField, fields, widgets);
        out = { ...out, items: String(walked._hid) } as IField;
    }

    // Register the (possibly rewritten) field itself.
    fields.set(hid, out);
    return out;
}

/**
 * Normalize a Form / Display / Entity / Field payload for the designer.
 *
 * The returned `value` is a clone where every embedded sub-field is a
 * hid-string. The `fields` / `widgets` arrays carry every embedded
 * resource the walker discovered — the host registers these into the
 * `<FieldResolverProvider>` so descendant render sites can resolve them.
 */
export function normalizeForResolver<T extends IValues>(input: T): NormalizeResult<T> {
    const fields = new Map<string, IField>();
    const widgets = new Map<string, IFieldWidget>();

    let value: T = input;

    // Form / Display payloads ship the entity inline. Walk entity.fields
    // (top-level schema) — these are the user's "real" fields.
    const entity = (input as IValues & { entity?: IValues & { fields?: ISchema } }).entity;
    if (entity && typeof entity === 'object' && entity.fields && typeof entity.fields === 'object') {
        const replaced: Record<string, string> = {};
        const newEntityFields: Record<string, string> = {};
        let changed = false;
        for (const [key, val] of Object.entries(entity.fields)) {
            if (isEmbeddedField(val)) {
                const walked = walkField(val as IField, fields, widgets);
                replaced[key] = String(walked._hid);
                newEntityFields[key] = String(walked._hid);
                changed = true;
            } else if (typeof val === 'string') {
                newEntityFields[key] = val;
            } else {
                newEntityFields[key] = val as unknown as string;
            }
        }
        if (changed) {
            value = {
                ...input,
                entity: { ...entity, fields: newEntityFields as unknown as ISchema },
            } as T;
        }
        void replaced;
    } else if (isEmbeddedField(input)) {
        // Bare field payload — walk it directly.
        const walked = walkField(input as unknown as IField, fields, widgets);
        value = walked as unknown as T;
    }

    return {
        value,
        fields: Array.from(fields.values()),
        widgets: Array.from(widgets.values()),
    };
}
