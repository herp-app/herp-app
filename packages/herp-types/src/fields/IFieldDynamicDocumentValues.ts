import type { IField, IFieldOptions } from "../IFields.js";
import type { IValues } from "../general.js";

/**
 * Where a dynamic schema comes from: a sibling reference field on the same
 * schema level, plus the name of the `dynamicDocumentSchema` field on the
 * referenced entity. The one addressing shape for BOTH halves of the pair —
 * `schemaSource` here and `inheritFrom` on the schema field are the same
 * pointer with different roles.
 *
 * Limited to ONE indirection on purpose — no deep paths, no chains.
 */
export interface IDynamicSchemaSource {
    /**
     * Schema-level KEY of the sibling reference on the same level — the key
     * the entity maps the field under, NOT the field config's `name` (the
     * same config may hang under different keys per entity).
     */
    referenceField: string;
    /** Schema-level KEY of the `dynamicDocumentSchema` field on the referenced entity. */
    schemaField: string;
}

export interface IFieldDynamicDocumentValuesOptions extends IFieldOptions {
    /**
     * `true` accepts a subset of the resolved schema (required entries may stay
     * empty) — used where a record freezes only part of a definition.
     */
    partial?: boolean;
}

/**
 * The INSTANCE half of the dynamic-document pair: stores and validates values
 * against a schema that is resolved at runtime from a referenced record.
 *
 * Usable only where `schemaSource` resolves; an empty reference means the value
 * must be empty. Values stay flat and typed, and reference/asset entries are
 * stored as plain hid strings so the shape survives any storage adapter.
 */
export interface IFieldDynamicDocumentValues extends IField<IFieldDynamicDocumentValuesOptions> {
    fieldType: "dynamicDocumentValues";
    schemaSource: IDynamicSchemaSource;
    defaultValue?: IValues;
}
