import Joi from "joi";
import { hidPattern } from "herp-types";

/**
 * @file Embedded widgets of the dynamic-document field pair.
 *
 * Entries of a `dynamicDocumentSchema` value are authored on a RECORD, so their
 * widgets cannot live as FieldWidget configurations — the widget INSTANCE is
 * embedded in the entry itself under the ordinary `defaultInputWidget` /
 * `defaultDisplayWidget` keys, while `widgetType` stays a reference into the
 * in-memory widget-type registry. Consumers split around that shape:
 *
 *   - authoring (`FieldDynamicDocumentSchema.validate`) EXTRACTS the embedded
 *     objects before running the entry through its field type's `schemaRaw`
 *     (which only accepts hid strings on those keys), validates them against
 *     {@link embeddedWidgetSchema}, and reattaches them afterwards — so an
 *     entry stores exactly what was authored;
 *   - values validation (`FieldDynamicDocumentValues`) STRIPS them before
 *     instantiating the runtime schema — widgets are a rendering concern and
 *     the Field constructors would reject the object shape.
 *
 * The read side needs no code here: the effective-schema endpoint returns the
 * stored entries as-is and the web form renderer already handles a populated
 * widget object on those keys.
 */

const WIDGET_KEYS = ["defaultInputWidget", "defaultDisplayWidget"] as const;

/**
 * The shape an embedded widget instance must have. Deliberately lean: only
 * `widgetType` is required, and its existence in the registry is NOT checked —
 * an unknown type falls back to the field type's default widget on the client
 * instead of making the record unwritable.
 */
const embeddedWidgetSchema = Joi.object().keys({
    _hid: Joi.string().pattern(hidPattern("FieldWidget")).optional(),
    type: Joi.string().valid("fieldWidget").optional(),
    bundle: Joi.string().optional(),
    name: Joi.string().optional(),
    label: Joi.string().optional(),
    description: Joi.string().optional(),
    forField: Joi.string().optional(),
    widgetType: Joi.string().pattern(hidPattern("FieldWidgetType")).required().label("Widget Type"),
    configuration: Joi.object().unknown(true).optional().label("Configuration"),
}).label("Embedded Widget");

export interface IExtractedWidget {
    /** Path of the widget key inside the entry, e.g. `["items", "defaultInputWidget"]`. */
    path: Array<string>;
    widget: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Walks an entry definition — the entry itself, its `items` (multiple) and any
 * group member under `items.fields` / `fields` — and rebuilds it WITHOUT the
 * embedded widget objects, collecting them by path. Hid strings on the widget
 * keys are left in place; only the object shape is extracted.
 */
export function extractEmbeddedWidgets(definition: Record<string, unknown>): {
    stripped: Record<string, unknown>;
    widgets: Array<IExtractedWidget>;
} {
    const widgets: Array<IExtractedWidget> = [];

    const walk = (node: Record<string, unknown>, path: Array<string>): Record<string, unknown> => {
        const out: Record<string, unknown> = { ...node };

        for (const key of WIDGET_KEYS) {
            if (isPlainObject(out[key])) {
                widgets.push({ path: [...path, key], widget: out[key] as Record<string, unknown> });
                delete out[key];
            }
        }

        if (isPlainObject(out.items)) {
            out.items = walk(out.items as Record<string, unknown>, [...path, "items"]);
        }
        if (isPlainObject(out.fields)) {
            const nextFields: Record<string, unknown> = {};
            for (const [name, member] of Object.entries(out.fields as Record<string, unknown>)) {
                nextFields[name] = isPlainObject(member) ? walk(member, [...path, "fields", name]) : member;
            }
            out.fields = nextFields;
        }

        return out;
    };

    return { stripped: walk(definition, []), widgets };
}

/** Error message when the embedded widget does not match the shape, else `undefined`. */
export function validateEmbeddedWidget(widget: Record<string, unknown>): string | undefined {
    const result = embeddedWidgetSchema.validate(widget);
    return result.error ? result.error.details[0].message : undefined;
}

/** Reattaches extracted widgets onto a (validated) entry, following their paths. */
export function reattachEmbeddedWidgets(
    definition: Record<string, unknown>,
    widgets: Array<IExtractedWidget>,
): Record<string, unknown> {
    let out = definition;
    for (const { path, widget } of widgets) {
        out = setAtPath(out, path, widget);
    }
    return out;
}

/** Immutable deep-set along a path of existing objects; missing segments are skipped. */
function setAtPath(node: Record<string, unknown>, path: Array<string>, value: unknown): Record<string, unknown> {
    const [head, ...rest] = path;
    if (rest.length === 0) {
        return { ...node, [head]: value };
    }
    const child = node[head];
    if (!isPlainObject(child)) { return node; }
    return { ...node, [head]: setAtPath(child, rest, value) };
}

/**
 * A schema map with every embedded widget object removed — what the runtime
 * schema instantiation gets to see. Pure and non-mutating.
 */
export function stripEmbeddedWidgets<T extends Record<string, unknown>>(schema: T): T {
    const out: Record<string, unknown> = {};
    for (const [name, definition] of Object.entries(schema)) {
        out[name] = isPlainObject(definition) ? extractEmbeddedWidgets(definition).stripped : definition;
    }
    return out as T;
}
