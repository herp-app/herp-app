import { BULK_OPERATIONS, bulkOperationKeysForFieldType } from "herp-types";
import type { IField } from "../fields/Field.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { ISchema } from "../schemas/ISchema.js";
import { isOfType } from "../utils/helper.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

// Operation sets, labels and names come from the SHARED module
// herp-types/bulkOperations — the sibling of filterOperators. This file only
// owns the api Field/ISchema construction around them (like FilterUtils).

/**
 * The value fields a bulk edit offers for one field: one sub-field per
 * operation, keyed by the operation key. A `same-type` operation clones the
 * source field (so the web renders the field's own widget), `multiple-of-type`
 * wraps the source's ITEMS in a multiple, and a value-less operation (`clear`)
 * is a boolean marker so the block still carries a value.
 */
export function getBulkOperationsForField(fieldToEdit: IField): ISchema {
    const field: IField = { ...fieldToEdit };
    const operations = bulkOperationKeysForFieldType(field.fieldType);
    const out: ISchema = {};

    // Items of a multiple, for the per-item operations.
    const itemsField: IField | undefined =
        field.fieldType === "multiple" && isOfType<IFieldMultiple>(field, "items") && typeof field.items !== "string"
            ? field.items as IField
            : undefined;

    for (const key of operations) {
        const descriptor = BULK_OPERATIONS[key];

        // A required field cannot be emptied.
        if (key === "clear" && field.optional !== true) { continue; }

        if (descriptor.valueShape === "same-type") {
            out[key] = {
                ...field,
                name: descriptor.name,
                label: descriptor.label,
                protected: false,
                optional: true,
                defaultValue: undefined,
            };
            continue;
        }

        if (descriptor.valueShape === "none") {
            out[key] = {
                type: "field",
                bundle: BUNDLE,
                fieldType: "boolean",
                name: descriptor.name,
                label: descriptor.label,
                protected: false,
                optional: true,
                defaultValue: true,
            };
            continue;
        }

        if (descriptor.valueShape === "multiple-of-type") {
            if (!itemsField) { continue; }
            out[key] = {
                type: "field",
                bundle: BUNDLE,
                fieldType: "multiple",
                name: descriptor.name,
                label: descriptor.label,
                protected: false,
                optional: true,
                items: {
                    ...itemsField,
                    protected: false,
                    optional: true,
                    defaultValue: undefined,
                },
            } as IField;
        }
    }

    return out;
}
