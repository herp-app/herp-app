import type { IField } from "./Field.js";
import { hidHex, hidType, parseContentType, REFERENCE_FIELD_TYPES as SHARED_REFERENCE_FIELD_TYPES } from "herp-types";
import HerpId from "../utils/idProvider/IdProvider.js";
import { isWalkable } from "../utils/valuePaths.js";

/**
 * @file The hid a reference value is stored under, read from its field definition alone: a single
 * reference takes its declared type with the given id, a referenceMultiple only one of the types it
 * lists (any content type when it lists none), an asset slot only an asset, a backwards reference only its declared type. What a write
 * follows before it is stored (the preparation pass, see Schema.prepare) is judged by this, so it can
 * only reach the record the stored value names. A leaf module: the field classes use it, so it imports
 * no schema or field class. The list of reference field types comes from herp-types, which its
 * clients (the mcp app) share.
 */

/**
 * The field types whose value names another record by its hid: the references and the asset slot.
 * Only such a value is a reference: populate follows it, the read mask judges it once it is
 * populated (PermissionChecker), and a write's preparation pass follows it. A hid-shaped string in
 * any other field (a string, a document's text, a list or keyValue of strings, an unknown value) is
 * data.
 */
const REFERENCE_FIELD_TYPES: ReadonlySet<string> = new Set(SHARED_REFERENCE_FIELD_TYPES);

/** Asset records live in the system assets content collection (see FieldAsset). */
const ASSET_CONTENT_TYPE = "Content__system__assets";

/** An object id as a hid carries it: 24 hex characters. */
const OBJECT_ID_HEX = /^[0-9a-fA-F]{24}$/;

/** Whether a field type names another record by its hid (see REFERENCE_FIELD_TYPES). */
export function isReferenceFieldType(fieldType: unknown): boolean {
    return typeof fieldType === "string" && REFERENCE_FIELD_TYPES.has(fieldType);
}

/** A field definition, as `getDefinition` nests them in `fields` (document, block) and `items` (multiple, keyValue). */
export function isFieldDefinition(value: unknown): value is IField {
    return isWalkable(value) && !Array.isArray(value) && typeof value.fieldType === "string";
}

/** What a field takes a reference value as (see storedReference). */
export interface IStoredReference {
    /** The hid the value names as the field stores it; absent when it names no record the field takes. */
    readonly hid?: string;
    /** Why a write is refused: the value names a type the field does not take. */
    readonly refused?: string;
}

/** Type and id of a reference value in any shape a reference field takes; undefined for anything else. */
function idOf(value: unknown): { type: string; hex: string } | undefined {
    if (value instanceof HerpId) {
        return { type: value.getType(), hex: value.toHexString() };
    }
    if (typeof value === "string" || value instanceof String) {
        const text = String(value);
        // A bare hex (no type) is taken as well.
        const parts = text.includes(".") ? { type: hidType(text), hex: hidHex(text) } : { type: "", hex: text };
        return OBJECT_ID_HEX.test(parts.hex) ? { type: parts.type, hex: parts.hex.toLowerCase() } : undefined;
    }
    if (!isWalkable(value) || Array.isArray(value)) {
        // An ObjectId as the database returns it.
        const hex = typeof (value as { toHexString?: unknown } | null)?.toHexString === "function"
            ? (value as { toHexString: () => string }).toHexString()
            : undefined;
        return hex && OBJECT_ID_HEX.test(hex) ? { type: "", hex: hex.toLowerCase() } : undefined;
    }
    // A populated record.
    if (value._hid !== undefined && value._hid !== null) {
        return idOf(value._hid);
    }
    // The storage shape of a referenceMultiple: `{_type, _objectId}`.
    if (typeof value._type === "string" && value._objectId !== undefined && value._objectId !== null) {
        const id = idOf(value._objectId);
        return id ? { type: value._type, hex: id.hex } : undefined;
    }
    if (typeof value.toHexString === "function") {
        return idOf(value.toHexString());
    }
    return undefined;
}

/** The type a single reference or a backwards reference declares. */
function declaredType(field: IField): string | undefined {
    const reference = field.reference;
    const type = isWalkable(reference) && !Array.isArray(reference) ? reference.type : undefined;
    return typeof type === "string" && type.length > 0 ? type : undefined;
}

/** The types a referenceMultiple lists. */
function listedTypes(field: IField): ReadonlyArray<string> {
    const references = Array.isArray(field.references) ? field.references : [];
    return references
        .map((reference) => isWalkable(reference) && !Array.isArray(reference) ? reference.type : undefined)
        .filter((type): type is string => typeof type === "string");
}

/**
 * Whether a referenceMultiple takes a record of `type`. A field that lists no type takes any content
 * type, like referenceMultipleAccepts in herp-types.
 */
function referenceMultipleTakes(field: IField, type: string): boolean {
    const listsNone = !Array.isArray(field.references) || field.references.length === 0;
    return listsNone ? parseContentType(type) !== undefined : listedTypes(field).includes(type);
}

/**
 * The hid `value` names as the reference field `field` stores it, or why a write is refused:
 * - `reference`: the declared type with the given id, whatever type the value names (FieldReference
 *   rewrites a hid of another type the same way and reports it);
 * - `referenceMultiple`: the hid, when its type is one the field lists, or any content type when it
 *   lists none; any other is refused, as FieldReferenceMultiple refuses it on a write;
 * - `asset`: the asset with the given id; a hid of another type is refused;
 * - `referenceBackwards`: the declared type with the given id; a hid of another type is refused. The
 *   value is virtual — the record does not store it.
 * A value that carries no id (no 24 hex characters) names nothing: the field's own validation decides
 * what to make of it. So does a field that is no reference.
 */
export function storedReference(field: IField, value: unknown): IStoredReference {
    const id = value === undefined || value === null ? undefined : idOf(value);
    if (!id) {
        return {};
    }
    switch (field.fieldType) {
        case "reference": {
            const type = declaredType(field);
            return type ? { hid: `${type}.${id.hex}` } : {};
        }
        case "referenceMultiple":
            return referenceMultipleTakes(field, id.type)
                ? { hid: `${id.type}.${id.hex}` }
                : { refused: `The reference to the type ${id.type || "(none)"} is not allowed.` };
        case "asset":
            return !id.type || id.type === ASSET_CONTENT_TYPE
                ? { hid: `${ASSET_CONTENT_TYPE}.${id.hex}` }
                : { refused: `The value names a record of ${id.type}, but this field holds an asset.` };
        case "referenceBackwards": {
            const type = declaredType(field);
            if (!type) {
                return {};
            }
            return !id.type || id.type === type
                ? { hid: `${type}.${id.hex}` }
                : { refused: `The value names a record of ${id.type}, but this field lists records of ${type}.` };
        }
        default:
            return {};
    }
}

/**
 * The hid of the record a write's preparation pass may follow from `value`, held by `field`: the hid
 * the field stores (see storedReference), and only for a value the record stores — a single
 * reference, a referenceMultiple of a listed type or an asset. Undefined for anything else: a field
 * that is no reference (a hid-shaped string is data), a backwards reference (virtual: the record
 * stores no such value), a type the field does not take, a value without an id.
 */
export function followedReference(field: IField | undefined, value: unknown): string | undefined {
    if (!field || !isReferenceFieldType(field.fieldType) || field.fieldType === "referenceBackwards") {
        return undefined;
    }
    return storedReference(field, value).hid;
}
