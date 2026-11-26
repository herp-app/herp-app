import type { IField } from "herp-types";
import { isPlainObject } from "lodash";

/**
 * @file The one platform rule for "this field has no value" (S8), used where a display hides its
 * empty fields and a fieldset counts them. Generic: `undefined`, `null`, `''`, `[]` and an object
 * without any non-empty own value (`_`-prefixed keys such as `_hid` ignored) are empty; `false` and
 * `0` are values, and strings are not trimmed (a blank is a value). Per field type: a measure without
 * an amount is empty, a date range without a start is empty, lists (multiple, referenceMultiple,
 * back-references) are empty without items, a reference/asset/vocabulary is empty only as
 * `''`/null/undefined (a populated object is a value), booleans and numbers only as null/undefined;
 * documents, blocks and key-value maps recurse into their sub fields.
 */

/** Field types whose every non-null value — `false` and `0` included — is a value. */
const SCALAR_TYPES = new Set(["boolean", "number", "percentage"]);

/** Field types holding a reference: an id string or a populated document. */
const REFERENCE_TYPES = new Set(["reference", "asset", "vocabulary"]);

/** Field types holding a list of items. A back-reference without hits is an empty list. */
const LIST_TYPES = new Set(["multiple", "referenceMultiple", "referenceBackwards"]);

/** The value narrowed to a field document, or undefined for an id string or anything else. */
function asField(candidate: unknown): IField | undefined {
    if (candidate && typeof candidate === "object" && typeof (candidate as { fieldType?: unknown }).fieldType === "string") {
        return candidate as IField;
    }
    return undefined;
}

/** The field describing `key` inside a composite value: a document's/block's sub field, a
 *  key-value map's item field. Undefined when the schema does not say (generic rules apply). */
function childField(field: IField | undefined, key: string): IField | undefined {
    if (!field) return undefined;
    if (field.fieldType === "keyValue") return asField(field.items);
    const fields = field.fields;
    if (isPlainObject(fields)) return asField((fields as Record<string, unknown>)[key]);
    return undefined;
}

/** Generic emptiness, after the type-specific rules had their say. */
function isEmptyGeneric(field: IField | undefined, value: unknown): boolean {
    if (value === "") return true;
    if (Array.isArray(value)) return value.length === 0;
    if (isPlainObject(value)) {
        return Object.entries(value as Record<string, unknown>).every(
            ([key, child]) => key.startsWith("_") || isEmptyValue(childField(field, key), child),
        );
    }
    return false;
}

/**
 * Whether `value` counts as empty for `field` (see the file comment). `field` may be undefined
 * (unknown schema): the generic rules apply then.
 */
export default function isEmptyValue(field: IField | undefined, value: unknown): boolean {
    if (value === undefined || value === null) return true;
    const fieldType = field?.fieldType;
    if (fieldType && SCALAR_TYPES.has(fieldType)) return false;
    if (fieldType && REFERENCE_TYPES.has(fieldType)) return value === "";
    if (fieldType && LIST_TYPES.has(fieldType) && Array.isArray(value)) return value.length === 0;
    if (fieldType === "measure" && isPlainObject(value)) {
        const amount = (value as { amount?: unknown }).amount;
        return amount === undefined || amount === null || amount === "";
    }
    // A date range without a start has no time to show, whatever else it holds
    if (fieldType === "dateRange" && isPlainObject(value)) {
        const startLocal = (value as { startLocal?: unknown }).startLocal;
        return startLocal === undefined || startLocal === null || startLocal === "";
    }
    return isEmptyGeneric(field, value);
}
