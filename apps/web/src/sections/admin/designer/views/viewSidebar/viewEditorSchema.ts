import type { IField } from "herp-types";

/**
 * @file Building blocks of the hard coded form schemas of the view type editors (planner, calendar).
 * The form values of such an editor hold the hid of the view entity under `entity`. A field picker
 * filters the fields of the entity by their types with that hid, and a display or form picker
 * filters by the entity. The fields get fixed ids, so the form keeps their state.
 */

/** The bundle of the fields of these schemas. These fields are never saved. */
const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Builds a field of an editor schema. */
export type EditorFieldBuilder = (path: string, name: string, fieldType: string, label: string, extra?: Record<string, unknown>) => IField;

/** Builds a reference to a field of an entity. */
export type EditorFieldReferenceBuilder = (
    path: string, name: string, label: string, referenceType: string, filter: string, extra?: Record<string, unknown>,
) => IField;

/**
 * The field builders of one editor schema. `prefix` starts the `_hid` of every field. The `_hid` is a
 * fixed name and not a real hid. The form keeps the state of a field under it, so it must never change.
 * `fieldReference` builds a reference to a field of an entity. `referenceType` names the list the
 * options come from. The picked hid keeps its own type, for example Field__date, because the
 * mappings copy it as it is.
 */
export function editorFieldBuilders(prefix: string): { field: EditorFieldBuilder; fieldReference: EditorFieldReferenceBuilder } {
    const field: EditorFieldBuilder = (path, name, fieldType, label, extra = {}) => ({
        _hid: `${prefix}.${path}`,
        type: "field",
        bundle: BUNDLE,
        fieldType,
        name,
        label,
        optional: true,
        ...extra,
    }) as unknown as IField;
    const fieldReference: EditorFieldReferenceBuilder = (path, name, label, referenceType, filter, extra = {}) =>
        field(path, name, "reference", label, { reference: { type: referenceType, filter }, ...extra });
    return { field, fieldReference };
}

/**
 * The expression that gives the hids of the fields of an entity in the form values.
 * `entityPath` is the path to the entity hid, absolute like "/entity" or relative to the reference
 * field like "./../entity". While the entity is not known, the placeholder stops the option list.
 */
export function entityFieldHidsExpression(entityPath: string): string {
    const path = `${entityPath}/fields`;
    return `{{context(formValues:${path};defaultValue:Could not resolve formValues:${path} ;hids)}}`;
}

/** The filter of a reference to the fields of an entity, by their field types. */
export function entityFieldFilter(entityPath: string, fieldTypes: string[], extra: Record<string, unknown> = {}): string {
    return JSON.stringify({
        _hid: "",
        fields: {
            _hid: { $in: entityFieldHidsExpression(entityPath) },
            fieldType: { $in: fieldTypes },
            ...extra,
        },
    });
}

/** The filter of a reference to a display or a form of the view entity. */
export const VIEW_ENTITY_FILTER = JSON.stringify({
    _hid: "",
    fields: { entity: { $eq: "{{context(formValues:/entity)}}" } },
});

/** The days of the week by their ISO number, 1 is Monday. The yml holds the number. */
export const WEEKDAY_ITEMS: Record<string, string> = {
    1: "Monday",
    2: "Tuesday",
    3: "Wednesday",
    4: "Thursday",
    5: "Friday",
    6: "Saturday",
    7: "Sunday",
};
