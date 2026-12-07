/**
 * @file THE single source for bulk-operation sets, labels and value shapes — shared,
 * pure data/logic with no runtime dependencies. The sibling of
 * `filterOperators.ts`: the api builds the per-entity bulk schema from these
 * tables (`system/bulkOperations`), the web only reads that served schema.
 *
 * Never duplicate these tables in api or web code — extend them here.
 */

/** The operations a bulk edit can apply to a field of the selected records. */
export type BulkOperationKey =
    | "set" | "clear"
    | "append" | "prepend"
    | "addItems" | "removeItems";

/**
 * Shape of an operation's value input relative to the edited field:
 *   - "same-type":        one value typed like the field itself (`set`).
 *   - "none":             no value at all (`clear`).
 *   - "multiple-of-type": an array whose items are typed like the field's
 *                         ITEMS (`addItems` / `removeItems` on a multiple).
 */
export type BulkOperationValueShape = "same-type" | "none" | "multiple-of-type";

export interface BulkOperationDescriptor {
    key: BulkOperationKey;
    /** Machine name of the generated value field (e.g. `append`). */
    name: string;
    /** Human label — the identical wording on api-served schemas and the web. */
    label: string;
    valueShape: BulkOperationValueShape;
}

/** Descriptor per operation key — labels/names/value shapes both sides use. */
export const BULK_OPERATIONS: Record<BulkOperationKey, BulkOperationDescriptor> = {
    set: { key: "set", name: "set", label: "Set", valueShape: "same-type" },
    clear: { key: "clear", name: "clear", label: "Clear", valueShape: "none" },
    append: { key: "append", name: "append", label: "Append", valueShape: "same-type" },
    prepend: { key: "prepend", name: "prepend", label: "Prepend", valueShape: "same-type" },
    addItems: { key: "addItems", name: "addItems", label: "Add entries", valueShape: "multiple-of-type" },
    removeItems: { key: "removeItems", name: "removeItems", label: "Remove entries", valueShape: "multiple-of-type" },
};

/**
 * Operation set per field type. A type without an entry is NOT offered at all
 * (unlike filters there is no fallback — writing a value the platform cannot
 * reason about must stay impossible). Array order is the offered order.
 *
 * `clear` additionally requires the field to be optional — a required field
 * cannot be emptied, so consumers gate it on `field.optional`.
 */
export const BULK_OPERATION_KEYS_PER_FIELD_TYPE: Record<string, readonly BulkOperationKey[]> = {
    "string": ["set", "append", "prepend", "clear"],
    "phone": ["set", "clear"],
    "number": ["set", "clear"],
    "percentage": ["set", "clear"],
    "boolean": ["set"],
    "enumeration": ["set", "clear"],
    "vocabulary": ["set", "clear"],
    "date": ["set", "clear"],
    "dateOnly": ["set", "clear"],
    "reference": ["set", "clear"],
    "asset": ["set", "clear"],
    "multiple": ["set", "addItems", "removeItems", "clear"],
    // Composite parent — the bulk form offers its COMPONENTS (amount/unit),
    // never the object itself; see BulkOperationFormSchema's composite handling.
    "measure": [],
    // Composite parent too. Its parts are coupled (local times, zone, all-day),
    // so the bulk form offers neither the object nor its parts.
    "dateRange": [],
};

/**
 * Field types the bulk form never offers, even as components of a composite:
 * generated/virtual values, secrets and structures the appliers cannot edit
 * in a meaningful way.
 */
export const BULK_EXCLUDED_FIELD_TYPES: readonly string[] = [
    "serial", "hid", "referenceBackwards", "referenceMultiple", "password",
    "block", "document", "documents", "keyValue", "filter",
    "dynamicDocumentSchema", "dynamicDocumentValues", "unknown",
];

/** Top-level system fields every record carries that a bulk edit must not touch. */
export const BULK_EXCLUDED_FIELD_NAMES: readonly string[] = [
    "_hid", "createdAt", "createdBy", "updatedAt", "updatedBy", "tenant", "deleted",
];

/**
 * The operation keys offered for a field of `fieldType`. Membership only:
 * `clear` still requires the field to be optional, and value-field
 * construction stays with the consumer.
 */
export function bulkOperationKeysForFieldType(fieldType: string): readonly BulkOperationKey[] {
    return BULK_OPERATION_KEYS_PER_FIELD_TYPE[fieldType] ?? [];
}

/** True when a bulk form may offer a field of this type at all. */
export function isBulkEditableFieldType(fieldType: string): boolean {
    return !BULK_EXCLUDED_FIELD_TYPES.includes(fieldType) && bulkOperationKeysForFieldType(fieldType).length > 0;
}
