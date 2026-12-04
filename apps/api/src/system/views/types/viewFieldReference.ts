import type { IFieldReferenceMultiple } from "../../fields/fields/FieldReferenceMultiple.js";

/**
 * @file A reference to a field of one or more field types, for the schemas of the view types
 * (planner, calendar). Field references keep their typed hid (Field__dateOnly.<hex>). A single
 * reference to the type "Field" would rewrite such a hid to Field.<hex>, and a single reference to
 * one field type rewrites a hid of another type to its own type (Field__string.<hex> becomes
 * Field__number.<hex>). A referenceMultiple refuses a hid of another type instead and still stores
 * one hid.
 */

/** The bundle of the system schemas of the view types. */
export const VIEW_TYPE_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** A reference to a field of one of the given types, also of only one type. */
export function fieldOfTypes(name: string, label: string, fieldTypes: string[], options: { optional?: boolean; description?: string } = {}): IFieldReferenceMultiple {
    return {
        type: "field",
        bundle: VIEW_TYPE_BUNDLE,
        fieldType: "referenceMultiple",
        name,
        label,
        ...options,
        references: fieldTypes.map((fieldType) => ({ type: `Field__${fieldType}` })),
    };
}
