import type { IField, IForm, ILayoutSlotMapping } from "herp-types";
import { getHid } from "../../../../../utils/helper";

/**
 * @file The size rule of a reference field's form (create or edit the referenced record): a small
 * form — a few input fields, no nested lists or documents, no embedded views, and while editing no
 * history (timeline) — opens right below the field, where the person is working; anything bigger
 * opens as a record window (the column beside the page). Read-only fields (created by, updated at)
 * and texts do not count.
 */

/** The most input fields a form may have to open below its field. */
export const MAX_COMPACT_FIELDS = 8;

/** Field types that hold lists or nested records: a form with one needs the room of a window. */
const NESTED_FIELD_TYPES = new Set([
    "multiple", "document", "block", "dynamicDocumentSchema", "dynamicDocumentValues", "referenceBackwards", "keyValue", "schema", "filter",
]);

/** Placements that show something without taking room or input: they do not count. */
const PASSIVE_ELEMENTS = new Set(["text", "message", "badge", "fieldset"]);

/** How one placement weighs: an input field, nothing, or too big for below the field. */
function weigh(slot: ILayoutSlotMapping, fieldsByHid: ReadonlyMap<string, IField>, editing: boolean): "input" | "none" | "big" {
    const element = slot.element ?? {};
    if (element.field) {
        const field = fieldsByHid.get(getHid(element.field.fieldReference));
        if (!field) return "input";
        if (NESTED_FIELD_TYPES.has(field.fieldType)) return "big";
        return field.options?.disabled || field.forbidden ? "none" : "input";
    }
    if (element.timeline) return editing ? "big" : "none";
    const kinds = Object.keys(element).filter((key) => element[key as keyof typeof element]);
    return kinds.every((kind) => PASSIVE_ELEMENTS.has(kind)) ? "none" : "big";
}

/** Whether `form` is small enough to open below its field (`editing`: an existing record). */
export function isCompactForm(form: Pick<IForm, "entity" | "layouts">, editing: boolean): boolean {
    const fieldsByHid = new Map(Object.values(form.entity?.fields ?? {}).map((field) => [getHid(field), field] as const));
    let inputs = 0;
    for (const slot of (form.layouts ?? []).flatMap((layout) => layout.slots ?? [])) {
        const weight = weigh(slot, fieldsByHid, editing);
        if (weight === "big") return false;
        if (weight === "input") inputs++;
    }
    return inputs > 0 && inputs <= MAX_COMPACT_FIELDS;
}
