import type { IField, IFieldOptions } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import type { IDynamicSchemaSource } from "./IFieldDynamicDocumentValues.js";

/**
 * Where a schema field takes its inherited base entries from — the shared
 * `IDynamicSchemaSource` pointer in its inheritance role. Deliberately ONE
 * indirection: the source must not itself inherit.
 */
export type IDynamicSchemaInheritance = IDynamicSchemaSource;

export interface IFieldDynamicDocumentSchemaOptions extends IFieldOptions {
    /** Field types an author may pick for entries. Empty/absent = no restriction. */
    allowedFieldTypes?: Array<string>;
    /** Upper bound on the number of own entries. */
    maxFields?: number;
}

/**
 * The DEFINITION half of the dynamic-document pair: its VALUE is a schema
 * (`ISchema`), authored on a record instead of in a field config — e.g. the
 * attribute definition carried by a product.
 *
 * Unlike `fieldType: "schema"` (config-only, no widget) this type is meant to
 * be edited through a widget, and it constrains what may be authored so the
 * value stays a flat, storable, queryable structure.
 */
export interface IFieldDynamicDocumentSchema extends IField<IFieldDynamicDocumentSchemaOptions> {
    fieldType: "dynamicDocumentSchema";
    /** Optional base entries inherited from a referenced record (one level). */
    inheritFrom?: IDynamicSchemaInheritance;
    defaultValue?: ISchema;
}

/**
 * One entry of a dynamic schema value. It is an ordinary field definition plus
 * an EXPLICIT position: the value is a map, and a map's key order is invisible
 * to the collaboration sync (a JSON Patch cannot express a pure key reorder)
 * and unreliable through storage round-trips — so the order every reader
 * sorts by (`sortedSchemaEntries`) is carried on the entry itself.
 *
 * `order` is authored by the schema manager: it renumbers its own entries
 * 0..n-1 on every drop and appends with max+1. Entries without an `order`
 * (legacy values, configuration-authored defaults) sort AFTER the ordered
 * ones, in their insertion order.
 */
export interface IDynamicSchemaEntry extends IField {
    order?: number;
}
