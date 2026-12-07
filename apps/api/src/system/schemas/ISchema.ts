
import type { ISchema as ISchemaBase } from "herp-types";
import type { ResolverContext } from "herp-expressions";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { IField } from "../fields/Field.js";
import type { IValues } from "../fields/BaseCollection.js";
import type Schema from "./Schema.js";
import SchemaCache from "./SchemaCache.js";

/**
 * @file Schema and validation contracts of the api core: validation modes, the options a schema
 * build hands to every field (among them whether the build may stage the populated records it
 * holds in the shared Resolver cache, `primeResolver`, whether defaults fill missing keys,
 * `applyDefaults`, and whether a null in a create empties a field, `nullEmpties`), field paths
 * and the asynchronous field preparation pass, which follows only what the record stores (the
 * fields of its level say which values are references) and reads a serial's record path as the
 * writer reads it (`RecordReader`); a dynamic document's schema source is read with system
 * context, so a stored record keeps its schema and values. A pass for a record that is already
 * stored says so (`existingRecord`): there a serial the writer's read cannot fill stays missing
 * instead of being refused or given a stand-in. Every field of the pass sees the values of the whole
 * record (`rootValues`), so a field deep inside it can read the record's tenant.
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
     * The build is server code's own record, loaded by it: what the database returned for a read
     * (references the storage populated, backwards lookups) or a configuration file. Only then do
     * the reference fields (reference, referenceMultiple, referenceBackwards, asset) stage a
     * populated record of their type in the shared Resolver cache, so the next `resolve` of its hid
     * builds it instead of reading it again. Never set for what a request carries — a payload, a
     * filter, a task submission, a scan: the client's copy of a record would stand in for the
     * stored one for every later reader.
     */
    primeResolver?: boolean;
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
    /**
     * The field of this level a value belongs to, by its name — by its index or key inside a list or
     * a keyValue, whose entries all belong to the list's `items`. It says which of the level's values
     * are references and which type each one takes: a preparation that loads a record by a value
     * follows only a reference, at the hid its field stores (see storedReferences.followedReference),
     * never a hid-shaped value of any other field. Absent only for direct calls outside
     * `Schema.prepare` (tests): such a call then follows no reference.
     */
    fieldOf?: (name: string) => IField | undefined;
    /** How the writer reads a record the pass loads (see RecordReader); absent for server code's own writes. */
    readRecord?: RecordReader;
    /**
     * The pass is for a write to a record that is already stored (an update, a delete, a kanban
     * move, a bulk edit), not a create. A value still missing there (a serial stored before its field
     * existed) is generated only from what the writer reads: when their read withholds what it needs
     * (a record they may not read, a value their roles hide), it stays missing and the write goes on.
     * A create keeps its own rule (the format's fallback, or a refused create).
     */
    existingRecord?: boolean;
    /**
     * The values of the whole record the pass is for, the top level of the first `Schema.prepare`
     * call. A field at any depth reads what belongs to the record there, for example the record's
     * tenant (a dateRange takes the zone of that tenant). A positioned sub-schema that prepares
     * again (a dynamic document's runtime schema) hands it on.
     */
    rootValues?: IValues;
    /** The stored values of the whole record before an update, like rootValues. */
    rootValuesBefore?: IValues;
}

/**
 * How the writer reads a record a write's preparation pass loads by a value of the write (a serial's
 * `{{context(record:…)}}`): `values` is the record as stored, loaded under `hid`; the answer is what
 * the writer reads of it — their roles' field rules and the guarded-entity projection applied — or
 * undefined when they may not read the record at all (no read on its type, a record filter, the row
 * rule of a guarded entity). On a create the pass then treats it as a record that does not exist; on
 * a write to a stored record (IFieldPreparation.existingRecord) what the read withholds leaves a
 * missing serial missing. The resolvers that write for a user hand one in (ContentResolver: create,
 * update, delete, bulk preview; ViewResolver: the kanban move); without one the pass reads with
 * system context, as server code writing its own records does. A dynamic document's schema source and what it inherits are read
 * with system context whatever is handed in, so a stored record keeps its schema and values (see
 * FieldDynamicDocumentValues).
 */
export type RecordReader = (hid: string, values: IValues) => IValues | undefined;

/** Options of `Schema.prepare`. */
export interface IPrepareOptions {
    /** See IFieldPreparation.allocateCounters. */
    allocateCounters?: boolean;
    /** See RecordReader. */
    readRecord?: RecordReader;
    /** See IFieldPreparation.existingRecord. */
    existingRecord?: boolean;
    /** See IFieldPreparation.rootValues. Without it the data of the call is the whole record. */
    rootValues?: IValues;
    /** See IFieldPreparation.rootValuesBefore. Without it the data before the update of the call is used. */
    rootValuesBefore?: IValues;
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
