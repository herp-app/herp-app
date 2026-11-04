
import type { ISchema as ISchemaBase } from "herp-types";
import type { ResolverContext } from "herp-expressions";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { IField } from "../fields/Field.js";
import type { IValues } from "../fields/BaseCollection.js";
import type Schema from "./Schema.js";
import SchemaCache from "./SchemaCache.js";

/**
 * @file Schema and validation contracts of the api core: validation modes, the options a schema
 * build hands to every field, field paths and the asynchronous field preparation pass.
 */

export enum ValidationMode {
    update = "UPDATE",
    create = "CREATE",
    read = "READ",
    saveLoad = "SAVE_LOAD", // Validated content loaded directly into a BaseCollection from a save place like the database. Maybe sometimes user adds fields but some entries don't have this fields BaseCollection still creates including sensitive information
    saveRead = "SAVE_READ", // Same as SAVE_LOAD but fields can strip sensitive information like password field.
}

export interface ISchemaValidationOptions {
    validationMode?: ValidationMode;
    schemaCache?: SchemaCache;
    keepEmptyValues?: boolean;
    strict?: boolean;
    resolverContext?: ResolverContext;
    /** Results of `Schema.prepare` — see IFieldWithPreparation. */
    prepared?: PreparedFieldValues;
    /**
     * Write intent for `Schema.buildPrepared`: its preparation pass draws the counter numbers the
     * generated values need (see IFieldPreparation.allocateCounters). Only paths that persist the
     * built record set it.
     */
    allocateCounters?: boolean;
    /**
     * Paths of the key-value fields the validated value sits in, outermost first. The segment
     * right after each is an entry key, not a field name. Set by FieldKeyValue for its entries;
     * read where path-keyed bookkeeping folds the entries of one map together (the foreign-type
     * report of FieldReference).
     */
    keyValuePaths?: ReadonlyArray<FieldPath>;
    /**
     * `false`: a key the data does not hold stays absent, no default fills it. What a field
     * generates for itself (a missing hid, a serial, a counter default) is still generated (see
     * Field.generatesValue). Used where defaults must not reach the stored value: content reads
     * and the revalidation of an update (a default belongs to creating a record), and the
     * comparison of a configuration's save-back. Default `true`.
     */
    applyDefaults?: boolean;
    /**
     * A `null` in the data of a create means "empty" as it does in an update: the key is left
     * out, no default fills it, and a required field refuses it. The contract of records
     * (content, workflow task forms, app settings); a configuration file loads in create mode and
     * keeps its nulls as written. Carried into nested builds.
     */
    nullEmpties?: boolean;
}

export interface IValidationOptions extends ISchemaValidationOptions {
    validationMode: ValidationMode;
    schemaCache?: SchemaCache;
}

export interface ISchema extends OverrideKeys<ISchemaBase, {
    [key: string]: IField;
}> {}


export type FieldPosition = string;
export type FieldPath = Array<FieldPosition>;

export interface IFieldWithSubFields {
    getSubSchema: () => Schema;
}

/** What a field's asynchronous preparation pass gets to look at. */
export interface IFieldPreparation {
    /** The values being written at this schema level. */
    values?: IValues;
    /** The values before an update, when there are any. */
    valuesBefore?: IValues;
    /**
     * The field's VALIDATE-TIME path for this preparation call — the same path
     * the result is stored under. Inside multiple/keyValue containers one field
     * instance serves every entry, so the instance-stamped `_path` may still
     * point at another entry (or another record entirely); `path` names the
     * entry this call is about. Absent only for direct calls outside
     * `Schema.prepare` (tests) — fall back to the stamped path then.
     */
    path?: FieldPath;
    /**
     * The pass runs for a write that persists the record: fields that generate a value from a
     * counter (`{{index(…)}}` in a serial format or a number default) draw its number now. Every
     * other pass — reads, dry-runs, collaboration checks — leaves it unset, so no number is ever
     * drawn for a value that is not stored, and `validate` generates nothing without a draw.
     */
    allocateCounters?: boolean;
}

/** Options of `Schema.prepare`. */
export interface IPrepareOptions {
    /** See IFieldPreparation.allocateCounters. */
    allocateCounters?: boolean;
}

/**
 * Fields that need ASYNCHRONOUS work before the synchronous `validate` can run —
 * e.g. loading a record whose data defines the field's runtime schema.
 *
 * `Schema.prepare` runs the pass and collects each result under the field's own
 * path; `validate` reads it back from `IValidationOptions.prepared`. Write paths
 * (resolvers) await the pass, read paths skip it and stay tolerant.
 *
 * A result that drew counter numbers carries them as `counterDraws` (see
 * `counters/counterDraws.ts`), so a write that fails can give them back.
 */
export interface IFieldWithPreparation {
    prepare(preparation: IFieldPreparation): Promise<unknown>;
}

/** Prepared results, keyed by the field's path (`FieldPath.join("/")`). */
export type PreparedFieldValues = Map<string, unknown>;
