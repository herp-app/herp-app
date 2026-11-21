import * as Mongoose from 'mongoose';
import BaseCollection from '../system/fields/BaseCollection.js';
import type { IValues } from '../system/fields/BaseCollection.js';
import SchemaBase from '../system/schemas/SchemaBase.js';
import * as Configs from '../serverconfig/index.js';
import type { IDataConfiguration } from '../serverconfig/index.js';
import { consoleError, consoleLog, deepOmit, isOfType, rewriteRegexOperators } from '../system/utils/helper.js';
import { eachFieldDeep, eachFieldValueDeep } from '../system/schemas/SchemaUtils.js';
import _ from 'lodash';
import HerpId from '../system/utils/idProvider/IdProvider.js';
import NotFoundError from '../system/systemLogMessages/NotFoundError.js';
import DataError from '../system/systemLogMessages/DataError.js';
import UniqueViolationError from '../system/systemLogMessages/UniqueViolationError.js';
import WriteConflictError from '../system/systemLogMessages/WriteConflictError.js';
import type { FieldPath, IFieldWithSubFields } from '../system/schemas/ISchema.js';
import FieldReference from '../system/fields/fields/FieldReference.js';
import FieldAsset from '../system/fields/fields/FieldAsset.js';
import FieldReferenceMultiple from '../system/fields/fields/FieldReferenceMultiple.js';
import FieldKeyValue from '../system/fields/fields/FieldKeyValue.js';
import FieldBlock from '../system/fields/fields/FieldBlock.js';
import FieldMultiple from '../system/fields/fields/FieldMultiple.js';
import type { IFieldMultiple } from '../system/fields/fields/FieldMultiple.js';
import Filter from '../system/filters/Filter.js';
import FieldReferenceBackwards from '../system/fields/fields/FieldReferenceBackwards.js';
import type { Populate } from '../system/schemas/Population.js';
import type { IWriteExpectation, StorageAdapter } from './StorageAdapter.js';
import { timed } from '../system/utils/requestTiming.js';
import { setInShapeOf } from '../system/utils/valuePaths.js';
import SystemLogMessageService from '../system/systemLogMessages/SystemLogMessageService.js';
import { HERP_INDEX_PREFIX, IndexChangeLog, LIST_INDEX_NAME, TEXT_INDEX_NAME, reconcileIndexes, type IWantedIndex } from './mongoIndexReconcile.js';
import { CONTENT_TYPE_ROOT, typeFamilyOf, typeMemberOf } from 'herp-types';

/**
 * @file The MongoDB storage adapter (mongoose): turns herp schemas into models and indexes,
 * converts hids and built filters into Mongo ids and queries, populates references, and reads
 * and writes records on the main or the versions store. A referenceMultiple is stored as
 * `{ _objectId, _document, _type, _model }`; filter conditions, indexes and backwards lookups on it
 * (and on a list of them) address its `_objectId`, and a populate leaves one whose `_model` is no
 * registered model as its bare hid. A backwards lookup joins live records only, never soft-deleted
 * ones. Database failures that are the
 * client's leave it typed: a missing record as NotFoundError (404), a taken unique value as
 * UniqueViolationError (409), a conditional replace that lost a race as WriteConflictError (409).
 * A record is stored in its own shape: a keyValue stays a document whatever its keys look like
 * (see _addMongoId). Backwards-reference lists are filled by a $lookup per list
 * (soft-deleted referencing records left out, ordered by the field's `reference.sort`); a filter
 * reads them at any depth of `$or` / `$and`, where `$exists` means "has / has no referencing
 * record" and a `$not` negates all its operators together, and a count resolves exactly the
 * lookups its filter reads. A list read cuts its page before the lookups, unless a condition or
 * the sort reads a backwards list — then only after them. The indexes are herp-named and
 * reconciled (mongoIndexReconcile): a default list index, the field indexes and, unless the
 * storage options leave it off, the full-text index.
 */

/** One storage index a field asked for (IField.index / IField.unique), collected while converting a schema. */
interface IStorageIndexSpec {
    /** Dotted document path of the field. */
    path: string;
    unique: boolean;
    /** BSON type alias for the partial filter of a unique index; undefined → `$exists: true`. */
    bsonType?: "string" | "number" | "bool" | "date" | "objectId";
}

/** How a collection is stored beyond its schema (createSchema / updateSchema). */
export interface IStorageSchemaOptions {
    /**
     * Keep the wildcard full-text index — the `$text` fallback of free-text search for entities
     * the search engine does not cover. Default true; an entity with `search.enabled` and stores
     * nobody searches (version snapshots) leave it off.
     */
    textIndex?: boolean;
}

/** Whether a query failed because it used `$text` on a collection without a text index. */
function isMissingTextIndex(error: unknown, query: FilterQuery): boolean {
    return query.$text !== undefined
        && typeof error === "object" && error !== null
        && ((error as { code?: unknown }).code === 27 || /text index required/i.test(String((error as { message?: unknown }).message)));
}

/** Mongo index options for a field-index spec: plain, or unique + partial on "value of the field's type present". */
function indexOptionsOf(spec: IStorageIndexSpec): Mongoose.IndexOptions {
    if (!spec.unique) { return {}; }
    return {
        unique: true,
        partialFilterExpression: {
            [spec.path]: spec.bsonType ? { $type: spec.bsonType } : { $exists: true },
        },
    };
}

/** Whether a value is a filter condition, an object of operators only (`{ $eq: … }`, `{ $in: [...] }`). */
function isOperatorCondition(value: unknown): boolean {
    return _.isPlainObject(value)
        && Object.keys(value as object).length > 0
        && Object.keys(value as object).every((key) => key.startsWith("$"));
}

/**
 * A filter value without the `_id`/`_hid` leftovers of the hid conversion (see `_addMongoId`) at
 * any depth. An `_id` holding a condition is no leftover but a `_hid` condition inside a logical
 * operator (`$or: [{ _hid: { $eq: … } }]`, as an own grant on users produces), and it stays.
 */
function withoutIdLeftovers(value: IValues): IValues {
    return deepOmit(value, ["_id", "_hid"], (key, condition) => !(key === "_id" && isOperatorCondition(condition)));
}

/**
 * A write's duplicate-key error (Mongo's E11000: a unique index already holds the value) as the
 * typed {@link UniqueViolationError}; undefined for any other error. The index's key pattern
 * names the fields, the record identity by its herp name `_hid`.
 */
function uniqueViolationOf(error: unknown, collectionName: string): UniqueViolationError | undefined {
    if (typeof error !== "object" || error === null || (error as { code?: unknown }).code !== 11000) {
        return undefined;
    }
    const keyPattern = (error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
    const fields = Object.keys(keyPattern).map((path) => path === "_id" ? "_hid" : path);
    return new UniqueViolationError({ collection: collectionName, fields, source: "MongoAdapter" });
}

/**
 * A sort made total by a final `_id` key. Records equal under the requested keys (a bulk import
 * sharing one `updatedAt`) otherwise come back in whatever order the server picks per query, and
 * skip/limit pages repeat some records and never show others. The tiebreak follows the direction
 * of the last requested key; a sort already naming `_id` or `_hid` (stored next to it, unique
 * too) stays as asked.
 */
function withIdTiebreak(sort: Mongoose.PipelineStage.Sort["$sort"]): Mongoose.PipelineStage.Sort["$sort"] {
    const keys = Object.keys(sort);
    if (keys.includes("_id") || keys.includes("_hid")) {
        return sort;
    }
    return { ...sort, _id: keys.length > 0 && sort[keys[keys.length - 1]] === -1 ? -1 : 1 };
}

/**
 * The paths of the empty `$in` sets in a built filter's values, named as the Mongo query names
 * them (a `_hid` in front of an operator becomes `_id`, as in `_addMongoId`). The value walk
 * only visits leaves, so an empty set left nothing behind and the condition fell away — it
 * matched every record, where Mongo reads `{ $in: [] }` as "matches nothing".
 */
function emptyInPaths(value: unknown, path: Array<string>): Array<Array<string>> {
    if (Array.isArray(value)) {
        return value.flatMap((entry, index) => emptyInPaths(entry, [...path, String(index)]));
    }
    if (!_.isPlainObject(value)) {
        return [];
    }
    return Object.entries(value as Record<string, unknown>).flatMap(([key, entry]) => {
        if (key === "$in" && Array.isArray(entry) && entry.length === 0) {
            const queryPath = [...path, key];
            return [queryPath.map((segment, index) => segment === "_hid" && queryPath[index + 1]?.startsWith("$") ? "_id" : segment)];
        }
        return emptyInPaths(entry, [...path, key]);
    });
}

/** The filter keys that combine branches (arrays of filter documents) instead of naming a field:
 *  their branches hold conditions, they are no condition operator. */
const LOGICAL_OPERATORS: ReadonlySet<string> = new Set(["$or", "$and", "$nor"]);

/**
 * Whether a query value mentions one of the given fields at any depth: by key path (`f`, `f.x`)
 * or as a `$f` field reference (inside `$expr`). Logical branches count, so a condition on a
 * looked-up field inside `$or` / `$and` is found like a top-level one.
 */
function mentionsField(value: unknown, names: ReadonlyArray<string>, key?: string): boolean {
    if (key !== undefined && !key.startsWith("$")
        && names.some((name) => key === name || key.startsWith(name + "."))) {
        return true;
    }
    if (typeof value === "string" && value.startsWith("$")
        && names.some((name) => value === "$" + name || value.startsWith("$" + name + "."))) {
        return true;
    }
    if (Array.isArray(value)) {
        return value.some((entry) => mentionsField(entry, names));
    }
    if (value !== null && typeof value === "object" && !(value instanceof RegExp) && !(value instanceof Date)
        && !(value instanceof Mongoose.Types.ObjectId)) {
        return Object.entries(value as Record<string, unknown>).some(([k, v]) => mentionsField(v, names, k));
    }
    return false;
}

/**
 * A query with every `$exists` on a looked-up backwards list moved to the list's first entry
 * (`<f>.0`). The $lookup always writes an array — empty when no record references this one — so
 * `<f>: { $exists }` holds for every record, while `<f>.0` exists exactly when a referencing
 * record does: `$exists: false` means "referenced by none", `true` "by at least one". A `$not`
 * holding `$exists` moves along. Other operators stay on `<f>` (the `$in` of referenced ids already
 * sits on `<f>._id`, see `_addMongoId`). One `$not` of the list spread over several of these keys
 * becomes an `$or` of the single negations (see {@link withSpreadNegationsJoined}). Recurses
 * through `$or`, `$and` and `$nor`, never into `$expr` or `$text`.
 */
function withBackwardsExists(query: IValues, lookupFields: ReadonlyArray<string>): IValues {
    if (lookupFields.length === 0) {
        return query;
    }
    const rewritten: IValues = {};
    for (const [key, value] of Object.entries(query)) {
        if (LOGICAL_OPERATORS.has(key) && Array.isArray(value)) {
            rewritten[key] = value.map((branch) => _.isPlainObject(branch) ? withBackwardsExists(branch as IValues, lookupFields) : branch);
            continue;
        }
        if (!lookupFields.includes(key) || !_.isPlainObject(value)) {
            rewritten[key] = value;
            continue;
        }
        const { $exists, $not, ...others } = value as Record<string, unknown>;
        const firstEntry: Record<string, unknown> = $exists !== undefined ? { $exists } : {};
        const remaining: Record<string, unknown> = { ...others };
        if (_.isPlainObject($not)) {
            const { $exists: notExists, ...notOthers } = $not as Record<string, unknown>;
            if (notExists !== undefined) {
                firstEntry.$not = { $exists: notExists };
            }
            if (Object.keys(notOthers).length > 0) {
                remaining.$not = notOthers;
            }
        } else if ($not !== undefined) {
            remaining.$not = $not;
        }
        if (Object.keys(remaining).length > 0) {
            rewritten[key] = remaining;
        }
        if (Object.keys(firstEntry).length > 0) {
            rewritten[`${key}.0`] = firstEntry;
        }
    }
    return withSpreadNegationsJoined(rewritten, lookupFields);
}

/**
 * A query whose backwards-list negations are whole again. A list's conditions land on up to three
 * keys — `<f>` itself, its referenced ids `<f>._id` (see `_addMongoId`) and its first entry `<f>.0`
 * (see {@link withBackwardsExists}) — and one `$not` holding operators of two of them, such as
 * `{ $not: { $in, $exists } }`, ends up as a `$not` on each key. Mongo ANDs those, NOT A AND NOT B,
 * where the filter (and its in-memory evaluation) means NOT (A AND B). Such a spread `$not` becomes
 * the `$or` of the single negations; a document that already has an `$or` gets it inside `$and`.
 */
function withSpreadNegationsJoined(query: IValues, lookupFields: ReadonlyArray<string>): IValues {
    const disjunctions: Array<IValues> = [];
    const joined: IValues = { ...query };
    for (const field of lookupFields) {
        const negatedKeys = [field, `${field}._id`, `${field}.0`].filter((key) =>
            _.isPlainObject(joined[key]) && (joined[key] as Record<string, unknown>).$not !== undefined);
        if (negatedKeys.length < 2) {
            continue;
        }
        disjunctions.push({
            $or: negatedKeys.map((key) => {
                const { $not, ...others } = joined[key] as Record<string, unknown>;
                if (Object.keys(others).length > 0) {
                    joined[key] = others;
                } else {
                    delete joined[key];
                }
                return { [key]: { $not } };
            }),
        });
    }
    if (disjunctions.length === 0) {
        return query;
    }
    if (disjunctions.length === 1 && joined.$or === undefined) {
        joined.$or = disjunctions[0].$or;
    } else {
        joined.$and = [...Array.isArray(joined.$and) ? joined.$and : [], ...disjunctions];
    }
    return joined;
}

/**
 * Where a backwards-reference value of a built filter goes in the Mongo query: on `<f>._id`, the
 * ids of the looked-up records. The field segment is the first one below `fields` that is no
 * logical operator or branch index — a fixed second segment renamed the `$or` of
 * `{ $or: [{ <f>: { $in: […] } }] }` to `$or._id`, and Mongo refused the query.
 */
function backwardsReferenceQueryPath(path: FieldPath): FieldPath {
    if (path[0] !== "fields") {
        // A record write: the virtual list is not part of the mongoose schema and never stored.
        return [path[0], path[1] + "._id", ...path.slice(2)];
    }
    const fieldIndex = path.findIndex((segment, index) =>
        index > 0 && !LOGICAL_OPERATORS.has(String(segment)) && !/^\d+$/.test(String(segment)));
    if (fieldIndex < 0) {
        return path;
    }
    const queryPath = [...path];
    queryPath[fieldIndex] = `${String(queryPath[fieldIndex])}._id`;
    return queryPath;
}

/** The BSON type alias of a mongoose schema type — what a partial unique index filters on. */
function bsonTypeOf(type: unknown): IStorageIndexSpec["bsonType"] {
    if (type === String) { return "string"; }
    if (type === Number) { return "number"; }
    if (type === Boolean) { return "bool"; }
    if (type === Date) { return "date"; }
    if (type === Mongoose.Schema.Types.ObjectId) { return "objectId"; }
    return undefined;
}

/** The sub-key of a stored referenceMultiple holding the referenced record's id. */
const REFERENCE_MULTIPLE_ID_KEY = "_objectId";

/**
 * The position of the condition key in the path of a filter value: the segment right in front of
 * the first condition operator — `["fields", "links", "$in", "0"]` → 1,
 * `["fields", "$or", "0", "links", "$not", "$eq"]` → 3. -1 for a record's own value path, which
 * never carries a `$` segment.
 */
function conditionKeyIndexOf(path: FieldPath): number {
    return path.findIndex((segment, index) => index > 0
        && index + 1 < path.length
        && !String(segment).startsWith("$")
        && String(path[index + 1]).startsWith("$")
        && !LOGICAL_OPERATORS.has(String(path[index + 1])));
}

/**
 * The values at `path` of a record (or of a list of records), every list on the way and at the end
 * stepped through — what a mongoose populate of `<path>.<key>` reaches.
 */
function valuesAtPath(value: unknown, path: ReadonlyArray<string>): Array<unknown> {
    if (Array.isArray(value)) { return value.flatMap((item) => valuesAtPath(item, path)); }
    if (path.length === 0) { return [value]; }
    if (value === null || typeof value !== "object") { return []; }
    return valuesAtPath((value as Record<string, unknown>)[path[0]], path.slice(1));
}

/**
 * The path below a list's own path a storage index of a list of references goes on: the list itself
 * for plain references (an array of ids), `_objectId` for referenceMultiple items. Undefined for
 * any other list — those keep getting no index.
 */
function referenceListIndexSuffix(items: unknown): Array<string> | undefined {
    if (items instanceof FieldReferenceMultiple) { return [REFERENCE_MULTIPLE_ID_KEY]; }
    if (items instanceof FieldReference) { return []; }
    return undefined;
}

/**
 * The Mongo collection of a content type. It is the part after "Content__", so
 * "Content__crm__customers" gives "crm__customers". Any other type gives undefined.
 */
function contentCollectionOf(type: string): string | undefined {
    return typeFamilyOf(type) === CONTENT_TYPE_ROOT ? typeMemberOf(type) : undefined;
}

export enum StorageTypes {
    Boolean = 'boolean',
    String = 'string',
    Number = 'number',
    Date = 'date',
    Array = 'array',
    Object = 'object',
    Reference = 'reference',
    ReferenceMultiple = 'referenceMultiple',
    Virtual = 'none',
}

type Query = Mongoose.Query<
    Pick<Pick<Mongoose.HydratedDocument<Mongoose.Document<IValues>>, '_id' | 'id'>, '_id' | 'id'>,
    Mongoose.Document<IValues>
>;
export type FilterQuery = Mongoose.FilterQuery<Mongoose.Document<Pick<Mongoose.Document<IValues>, '_id'>>>;

/**
 * Which physical store a collection lives in. "main" is the primary database
 * (`database.main`); "versions" is the secondary connection (`database.versions`,
 * falling back to main) used for heavy, rarely-read data like full version
 * snapshots — so it can be hosted on a separate / slower server. A future
 * adapter (Postgres, …) implements the same `store` switch on these methods.
 */
export type StorageTarget = "main" | "versions";

class MongoAdapter implements StorageAdapter {
    private static _instance: MongoAdapter;
    private _db: Mongoose.Mongoose;
    private _dbPatch: Mongoose.Connection;
    private _models = new Map<string, Mongoose.Model<Mongoose.Document<IValues>>>();
    private _schemas = new Map<string, SchemaBase>();
    // Parallel registries for the "versions" store (the _dbPatch connection).
    private _versionModels = new Map<string, Mongoose.Model<Mongoose.Document<IValues>>>();
    private _versionSchemas = new Map<string, SchemaBase>();
    /** Pending field-index builds per collection (see createSchema) — awaitable, never blocking boot. */
    private _indexBuilds = new Map<string, Promise<void>>();
    /** The wanted indexes each collection was last reconciled to — an unchanged set skips the round trips. */
    private _reconciledIndexes = new Map<string, string>();
    /** The index changes of all collections, written as one console line per action. */
    private readonly _indexChanges = new IndexChangeLog();

    /** The mongoose connection backing a given store target. */
    private _connectionFor(store: StorageTarget): Mongoose.Mongoose | Mongoose.Connection {
        return store === "versions" ? this._dbPatch : this._db;
    }

    /** The model registry backing a given store target. */
    private _modelsFor(store: StorageTarget): Map<string, Mongoose.Model<Mongoose.Document<IValues>>> {
        return store === "versions" ? this._versionModels : this._models;
    }

    /** The schema registry backing a given store target. */
    private _schemasFor(store: StorageTarget): Map<string, SchemaBase> {
        return store === "versions" ? this._versionSchemas : this._schemas;
    }


    private constructor() {}

    public static getInstance(): MongoAdapter {
        if (!MongoAdapter._instance) {
            MongoAdapter._instance = new MongoAdapter();
        }

        return MongoAdapter._instance;
    }

    /**
     * The native (driver-level) database handle of a store. Used for low-level
     * operations that bypass the schema/model layer — e.g. CronService's
     * atomic lock collection (unique insert + TTL index), or a migration
     * script that rewrites the version history on both stores.
     *
     * The main store is always connected. The versions store is connected
     * best-effort (see {@link init}), so asking for it can yield undefined.
     */
    public getNativeDb(): Mongoose.mongo.Db;
    public getNativeDb(store: StorageTarget): Mongoose.mongo.Db | undefined;
    public getNativeDb(store: StorageTarget = "main"): Mongoose.mongo.Db | undefined {
        if (store === "versions") {
            return this._dbPatch?.db;
        }
        return this._db.connection.db;
    }

    public async init(config: IDataConfiguration = Configs.getDatabaseConfig()) {
        // set mongo settings
        Mongoose.pluralize(null);

        // connect to default, main database. The main DB is required — fail
        // fast with a clear message instead of letting the first query buffer
        // and time out 10s later with a cryptic error. serverSelectionTimeoutMS
        // bounds how long we wait for a reachable server before erroring.
        try {
            this._db = await Mongoose.connect(config.main, { serverSelectionTimeoutMS: 5000 });
            consoleLog(`Connected to main database: ${config.main}`);
        } catch (error) {
            throw new Error(
                `Unable to connect to main database "${config.main}". Is MongoDB running? ` +
                `${error instanceof Error ? error.message : String(error)}`,
            );
        }

        // Connect to versions database (best-effort: falls back to main, and a
        // failure here must not abort startup — only snapshot writes use it).
        const versionConnection: string = config.versions || config.main;
        try {
            this._dbPatch = await Mongoose.createConnection(versionConnection, { serverSelectionTimeoutMS: 5000 }).asPromise();
            consoleLog(`Connected to versions database: ${versionConnection}`);
        } catch (error) {
            consoleLog(`Unable to connect to versions database: ${versionConnection}`);
        }
    }

    /**
     * Converts a SchemaBase to the mongoose schema
     *
     * `parentMayBeMissing` is set below a block (only its chosen alternative is stored) and below an
     * optional document: mongoose checks `required` on a nested path even when its parent is not
     * there, so no `required` is set below such a parent. herp's own validation decides those
     * fields, for the alternative that was chosen and the document that is there.
     *
     * @private
     * @param {SchemaBase} schema
     * @return {*}  {Mongoose.SchemaDefinition}
     * @memberof MongoAdapter
     */
    private _convertToSchema(
        schema: SchemaBase,
        path: Array<string> = [],
        skipPath?: boolean,
        indexes?: Array<IStorageIndexSpec>,
        parentMayBeMissing: boolean = false,
    ): Mongoose.SchemaDefinition {
        const schemaDraft: Mongoose.SchemaDefinition  = { deleted: Boolean };
        for (const [key, field] of Object.entries(schema.fields)) {

            let fieldDefinition: Mongoose.SchemaTypeOptions<any> = {}; // any here is used by mongoose as well

            // Set the type of each field
            switch (field.storageType) {
                case StorageTypes.Boolean:
                    fieldDefinition.type = Boolean;
                    break;

                case StorageTypes.String:
                    fieldDefinition.type = String;
                    break;

                case StorageTypes.Number:
                    fieldDefinition.type = Number;
                    break;

                case StorageTypes.Date:
                    fieldDefinition.type = Date;
                    break;

                case StorageTypes.Array:
                    if (isOfType<IFieldWithSubFields>(field, "getSubSchema")) {
                        const subSchema = field.getSubSchema();

                        // Skip multiple fields that holding virtual fields
                        if (subSchema.fields.items.storageType === StorageTypes.Virtual) {
                            continue;
                        }

                        schemaDraft[key] = {
                            type: [
                                this._convertToSchema(subSchema, [...path, key], true).items
                            ],
                            required: !field.optional && !parentMayBeMissing,
                            default: undefined,
                        };

                        // A list of references asking for an index gets a (multikey) one on its
                        // references, which "used in", timelines and filters on the list query.
                        // Never unique: a multikey unique index is never what a field-level flag
                        // means. Any other list keeps getting none.
                        const referenceSuffix = referenceListIndexSuffix(subSchema.fields.items);
                        if (field.index && indexes && !skipPath && referenceSuffix) {
                            indexes.push({ path: [...path, key, ...referenceSuffix].join("."), unique: false });
                        }
                        continue;
                    }
                    break;

                case StorageTypes.Object:
                    // keyValue maps have DYNAMIC keys — a nested schema built
                    // from the fixed `items` sub-schema would silently strip
                    // every real key on save. Store them as Mixed.
                    if (field instanceof FieldKeyValue) {
                        fieldDefinition.type = Mongoose.Schema.Types.Mixed;
                        break;
                    }
                    if (isOfType<IFieldWithSubFields>(field, "getSubSchema")) {
                        const childrenMayBeMissing = parentMayBeMissing || field.optional === true || field instanceof FieldBlock;
                        schemaDraft[key] = this._convertToSchema(field.getSubSchema(), [...path, ...skipPath ? [] : [key]], undefined, indexes, childrenMayBeMissing);
                        continue;
                    }
                    break;

                case StorageTypes.Reference:
                    if (field instanceof FieldReference) {
                        fieldDefinition.type = Mongoose.Schema.Types.ObjectId;
                        const collection = contentCollectionOf(field.referenceTo);
                        if (collection !== undefined) {
                            fieldDefinition.ref = collection;
                        } 
                    }

                    // Asset fields are references into the system assets
                    // collection — without a mongoose type the value would be
                    // silently dropped on save.
                    if (field instanceof FieldAsset) {
                        fieldDefinition.type = Mongoose.Schema.Types.ObjectId;
                        fieldDefinition.ref = "system__assets";
                    }

                    // Nested paths are validated even when the whole reference is left out, so
                    // its parts are only required where the reference is: an optional one
                    // stays optional (herp's own validation always writes both parts).
                    if (field instanceof FieldReferenceMultiple) {
                        fieldDefinition = {
                            _objectId: {
                                type: Mongoose.Schema.Types.ObjectId,
                                required: !field.optional && !parentMayBeMissing,
                            },
                            _document: {
                                type: Mongoose.Schema.Types.ObjectId,
                                refPath: [...path,  ...skipPath ? [] : [key], "_model"].join("."),
                            },
                            _type: {
                                type: String,
                                required: !field.optional && !parentMayBeMissing,
                            },
                            _model: {
                                type: String,
                            },
                        };
                    }
                    break;

                case StorageTypes.Virtual:
                    // Do nothing with the mongodb schema on virtual fields... They will be injected via the $lookup in a query later
                    continue;

                default:
                    throw new Error('storage type not supported: ' + field.storageType);
            }

            // Indexes are declared on the SCHEMA (see createSchema), not per
            // field: a unique index must be PARTIAL — only documents that carry
            // the field take part — or every optional unique field would
            // collide on "missing" (mongoose's field-level `unique` cannot
            // express that). Fields inside a repeatable (`skipPath`, the items
            // of a multiple) are skipped: a multikey unique index is never what
            // a field-level flag means. A referenceMultiple is a subdocument: its
            // index goes on the referenced id.
            if ((field.unique || field.index) && indexes && !skipPath) {
                const isReferenceMultiple = field instanceof FieldReferenceMultiple;
                indexes.push({
                    path: [...path, key, ...isReferenceMultiple ? [REFERENCE_MULTIPLE_ID_KEY] : []].join("."),
                    unique: field.unique === true,
                    bsonType: isReferenceMultiple ? "objectId" : bsonTypeOf(fieldDefinition.type),
                });
            }

            schemaDraft[key] = fieldDefinition;
            
        }

        return schemaDraft;
    }

    /**
     * Handles the population of reference fields - fetches the referenced data
     *
     * @private
     * @param {Query} query a query object to apply the population via mongoose
     * @param {Mongoose.Schema} [collectionSchema] fields configuration to extract the fields to populate
     * @param {string} [path=''] chain path of the current position in the fields configuration
     * @return {*}
     * @memberof MongoAdapter
     */
    private async _populate(results: any[], collectionName: string, populate?: Populate) {
        const schema = this._schemas.get(collectionName);
        let output = results;
        
        const promises: Array<Promise<any>> = [];

        eachFieldDeep(schema, (path, fieldName, field) => {
            // An async function, not a `new Promise(async …)` executor: a throw in there never
            // settled the promise, so a failing populate hung the whole read instead of failing it.
            const promise = (async () => {
                const populateField = async (fieldToCheck, pathToSet) => {
                    if (fieldToCheck.fieldType === "reference" || fieldToCheck.fieldType === "asset") {
                        output = await timed("db", () => this._models.get(collectionName).populate(
                            results, 
                            {
                                path: pathToSet.join("."),
                                transform: doc => doc ? doc.toObject() : doc,
                            }));
                    }
                    
                    // A dangling target populates `_document` to null; the stored `_type` /
                    // `_objectId` stay, so the read keeps the bare hid (see FieldReferenceMultiple).
                    // A target whose model is unknown stays unpopulated the same way.
                    if (fieldToCheck.fieldType === "referenceMultiple") {
                        const restoreModels = this._hideUnregisteredModels(results, pathToSet);
                        try {
                            output = await timed("db", () => this._models.get(collectionName).populate(
                                results, 
                                {
                                    path: [...pathToSet, "_document"].join("."),
                                    transform: doc => doc ? doc.toObject() : doc,
                                }));
                        } finally {
                            restoreModels();
                        }
                    }
                };
                
                if (populate?.level || (populate?.paths && _.find(populate.paths, (val) => _.isEqual(val, path)))) {
                    if (isOfType<IFieldMultiple>(field, "items")) {
                        await populateField(field.items, path);
                    } else {
                        await populateField(field, path);
                    }
                }

                return output;
            })();
           
            promises.push(promise);
        });

        await Promise.all(promises);

        return output;
    }

    /**
     * Takes the referenceMultiple values at `path` of the records whose `_model` names no registered
     * model (a typo, a removed entity, an app no longer installed, a schema that did not build) out
     * of a populate of their `_document`: mongoose resolves the `refPath` model of every value and
     * throws MissingSchemaError at the first unknown one, which failed the read of every record
     * holding such a link. Their `_document` stays unpopulated, so the read keeps the bare hid, as
     * for a dangling target. Returns what puts their `_model` back.
     */
    private _hideUnregisteredModels(results: ReadonlyArray<unknown>, path: FieldPath): () => void {
        const hidden: Array<{ value: { _model?: unknown }; model: string }> = [];
        for (const value of valuesAtPath(results, path.map(String))) {
            if (value === null || typeof value !== "object") { continue; }
            const stored = value as { _model?: unknown };
            if (typeof stored._model === "string" && !this._models.has(stored._model)) {
                hidden.push({ value: stored, model: stored._model });
                delete stored._model;
            }
        }
        return () => {
            for (const { value, model } of hidden) {
                value._model = model;
            }
        };
    }

    private _convertToMongoId(herpId: string | Mongoose.Types.ObjectId): Mongoose.Types.ObjectId {
        const asString = typeof herpId === "object" ? herpId.toString() : herpId;
        const idParts = asString.split('.');
        const id = idParts.length === 2 ? idParts[1] : idParts[0];
        return new Mongoose.Types.ObjectId(id);
    }

    /**
     * Refuses a filter that is not a schema-BUILT {@link Filter}: hand-written
     * objects cast into the parameter carry no `values`, the value walk in
     * {@link _addMongoId} then produces an EMPTY mongo query, and the call
     * silently matches EVERYTHING (or crashed on the count) — the dangerous
     * half of the fake-filter bug. Passing no filter at all stays legal and
     * unfiltered, and a REAL built filter with empty `fields` is a legal
     * explicit match-all (build may even strip the empty `fields` document
     * from its values, so instance identity — not value shape — is the
     * reliable signal). Build filters with
     * `FilterService.getFilterSchema(schema).build(...)`.
     */
    private _assertBuiltFilter(filter: Filter, method: string): void {
        if (!(filter instanceof Filter)) {
            throw new DataError({
                message: `MongoAdapter.${method} received a filter without built values — create it with FilterService.getFilterSchema(schema).build(...) instead of casting a plain object.`,
                source: "MongoAdapter",
            });
        }
    }

    /**
     * The values of a record (or a built filter) as Mongo stores them, rebuilt from the leaves of the
     * value walk: hids as ObjectIds, references in the stored shape of their field. Each container
     * is made in the shape the record holds there (see setInShapeOf): a keyValue stays a document
     * whatever its keys look like. `_.set` made a list for a key like "100", so the keyValue was
     * stored as a list of nulls, its other entries were lost and every read of it failed.
     */
    private _addMongoId(baseCollection: BaseCollection): IValues {
        const data: IValues = {};
        const source = baseCollection.values;
        eachFieldValueDeep(baseCollection, (path, fieldName, field) => {
            if (!_.has(baseCollection.values, path)) {
                return;
            }

            const value = _.cloneDeep(_.get(baseCollection.values, path));

            // Transform _hids to _id
            if (field.fieldType === "hid") {
                const id = new HerpId(value as string);
                const mongoDb = this._convertToMongoId(id.toHexString());

                // Inside a filter operator (e.g. _hid: {$in: [...]}, _hid: {$eq: "..."},
                // _hid: {$not: {$in: [...]}}) we must rename _hid -> _id at the field-name
                // segment and write the ObjectId to the original path so array operators
                // like $in / $nin keep their array shape. At any depth: a `_hid` condition
                // inside `$or`/`$and` (several roles' own grants on users) is renamed the same
                // way, where it used to become an empty branch that matched every record.
                const operatorIdx = path.findIndex((seg, index) => index > 0 && path[index - 1] === "_hid" && typeof seg === "string" && seg.startsWith("$"));
                if (operatorIdx > 0) {
                    const renamedPath = [...path];
                    renamedPath[operatorIdx - 1] = "_id";
                    setInShapeOf(data, renamedPath, mongoDb, source, path);
                    return;
                }

                setInShapeOf(data, [..._.initial(path), "_id"], mongoDb, source);
                setInShapeOf(data, [..._.initial(path), "_hid"], id.toString(), source);
                return;
            }

            // Transform references from _hid format to mongo _id
            if (field.fieldType === "reference") {
                const id = new HerpId(value);
                setInShapeOf(data, path, this._convertToMongoId(id.toHexString()), source);
                return;
            }

            // Asset fields store references into system__assets — same
            // hid → ObjectId conversion as plain references.
            if (field.fieldType === "asset") {
                const id = new HerpId(value);
                setInShapeOf(data, path, this._convertToMongoId(id.toHexString()), source);
                return;
            }

            // Transform referenceBackwards from _hid format to mongo _id and append ._id to the path because of $lookup aggregation.
            // `_.set` stays here: the renamed part `<index>._id` is no index, so it makes a document there, as it always did.
            if (field.fieldType === "referenceBackwards") {
                const id = new HerpId(value);
                _.set(data, backwardsReferenceQueryPath(path), this._convertToMongoId(id.toHexString()));
                return;
            }

            // Transform references from _hid format to mongo specific format
            if (field.fieldType === "referenceMultiple") {
                const id = new HerpId(value);

                // A filter condition (`links: { $eq | $ne | $in | $not: … }`, on one
                // referenceMultiple or a list of them) compares the stored `_objectId` alone. As the
                // whole subdocument it never matched: Mongo compares subdocuments key by key in
                // stored order, and list items carry an own `_id` besides.
                const conditionKeyIndex = conditionKeyIndexOf(path);
                if (conditionKeyIndex > 0) {
                    const renamedPath = [...path];
                    renamedPath[conditionKeyIndex] = `${path[conditionKeyIndex]}.${REFERENCE_MULTIPLE_ID_KEY}`;
                    setInShapeOf(data, renamedPath, this._convertToMongoId(id.toHexString()), source, path);
                    return;
                }

                setInShapeOf(data, path, {
                    _objectId: this._convertToMongoId(id.toHexString()),
                    _document: contentCollectionOf(id.getType()) !== undefined ? this._convertToMongoId(id.toHexString()) : undefined,
                    _model: contentCollectionOf(id.getType()),   
                    _type: id.getType(),
                }, source);
                return;
            }

            setInShapeOf(data, path, value, source);
        });
        return data;
    }


    private _removeMongoId(data: IValues & {__v?: number}): IValues {
        let d = _.omit(data, ["_id", "__v"]);

        for (const key in d) {
            if (d[key]) {
                const sub = d[key];
                if (Array.isArray(sub)) {
                    sub.forEach((elem, index) => {
                        // typeof null === "object", and null has no constructor —
                        // a dangling reference target (mongoose transforms it to
                        // null inside a `multiple` array) would throw here and take
                        // down every read of the collection.
                        if (elem !== null && typeof elem === "object" && elem.constructor?.name === "Object") {
                            d[key][index] = this._removeMongoId(elem as IValues);
                        }
                    });
                } else if (typeof sub === "object" && sub.constructor?.name === "Object") {
                    d[key] = this._removeMongoId(sub as IValues);
                }
            }
        }
        return d;
    }

    private _createAggregation(
        collectionName: string,
        schema: SchemaBase,
        fQuery: FilterQuery,
        options?: {
            aggregationPipeline?: Mongoose.PipelineStage[],
            isDocumentCount?: boolean, // when a document count is coming in only resolving for set filter is necessary to speed up query
            store?: StorageTarget,
            /** Sort and page of a list read — placed before the lookups when nothing after them needs a looked-up field. */
            page?: { sort?: Mongoose.PipelineStage.Sort["$sort"]; skip?: number; limit?: number },
        }
    ) {
        const selectedModel = this._modelsFor(options?.store ?? "main").get(collectionName);
        // Every backwards list of the schema, by the field the $lookup writes.
        const lookups: Array<{ field: string; stage: Mongoose.PipelineStage.Lookup }> = [];

        for (const [fieldName, field] of Object.entries(schema.fields)) {
            if (field.storageType === StorageTypes.Virtual || (field.storageType === StorageTypes.Array &&  isOfType<FieldMultiple>(field, "getSubSchema") && field.getSubSchema()?.fields?.items.storageType === StorageTypes.Virtual)) {
                const backwardsField = isOfType<FieldMultiple>(field, "getSubSchema")
                    ? field.getSubSchema().fields.items as FieldReferenceBackwards
                    : field as FieldReferenceBackwards;

                const collection = contentCollectionOf(backwardsField.referenceBackTo);
                if (collection !== undefined) {
                    const foreignIdPath = this._referenceIdPath(collection, backwardsField.foreignFieldKey);
                    lookups.push({ field: fieldName, stage: {
                        $lookup: {
                            from: collection,
                            let: {
                                id: "$_id"
                            },
                            pipeline: [
                                ... backwardsField.multiple ? [{ 
                                    $addFields: {
                                        lookupField: {
                                            $cond: {
                                                if: {
                                                    $ne: [ { $type: "$" + backwardsField.foreignFieldKey }, "array" ]
                                                },
                                                then: [],
                                                else: "$" + foreignIdPath,
                                            }
                                        }
                                    }
                                }] : [],
                                {
                                    $match: {
                                        // A soft-deleted record no longer references anything: it
                                        // leaves the backwards list (and its count) like it leaves
                                        // every list read. Records without the flag stay.
                                        deleted: { $ne: true },
                                        $expr: {
                                            $and: [
                                                backwardsField.multiple ? {$in: ["$$id", "$lookupField"]}
                                                    : {$eq: ["$$id", "$" + foreignIdPath]},
                                            ]
                                        }
                                    }
                                },
                                // `reference.sort` of the field — total like a list sort (see withIdTiebreak).
                                ...backwardsField.sort ? [{ $sort: withIdTiebreak(backwardsField.sort) }] : [],
                            ],
                            as: fieldName,
                        },
                    }});
                }
            }
        }

        const fQueryWithoutText = _.omit(fQuery, ["$text"]);
        // `{ $regex, $options }` → RegExp (flags folded in), see rewriteRegexOperators;
        // `$exists` on a backwards list → on its first entry, see withBackwardsExists.
        const fQueryWithCorrectRegex = withBackwardsExists(rewriteRegexOperators(fQueryWithoutText), lookups.map(({ field }) => field));

        // A count resolves only the lookups its filter reads — at any depth: a condition on a
        // backwards list inside `$or` / `$and` lost its lookup here once, and the count then
        // tested a field that was not there (find and count disagreed).
        const neededLookups = options?.isDocumentCount
            ? lookups.filter(({ field }) => mentionsField(fQueryWithCorrectRegex, [field]))
            : lookups;

        // The lookups used to run before the whole $match, so every backwards
        // reference was joined for every document of the collection and only
        // then filtered. Mongo does not move a $match past a $lookup on its
        // own; split it: conditions on stored fields match first (index-able,
        // shrinks the set the lookups run on), conditions on looked-up fields
        // match after the lookups that produce them.
        const lookupFields = neededLookups.map(({ field }) => field);
        const { before: matchBeforeLookups, after: matchAfterLookups } = this._splitMatchByLookups(fQueryWithCorrectRegex, lookupFields);

        // Sort and page: with lookups, they used to run after the lookups, so every backwards
        // reference was joined for every matching document before a page of them was cut — and
        // a sort after a $lookup can use no index. When neither the remaining match nor the sort
        // needs a looked-up field, the page is cut first and only its documents are joined.
        // A condition on a backwards list — its ids (`<f>._id`), its first entry (`<f>.0`, the
        // rewritten `$exists`) or the list inside `$or` / `$and` — lands in matchAfterLookups and
        // holds the page back until after the lookups: cut before, a page could hold none of
        // the matches while the count still reports them.
        const page = options?.page;
        const pageStages: Mongoose.PipelineStage[] = [
            ...page?.sort ? [{ $sort: page.sort }] : [],
            ...page?.skip ? [{ $skip: page.skip }] : [],
            ...page?.limit ? [{ $limit: page.limit }] : [],
        ];
        const sortNeedsLookup = Object.keys(page?.sort ?? {})
            .some((key) => lookupFields.some((name) => key === name || key.startsWith(name + ".")));
        const pageFirst = lookups.length > 0 && Object.keys(matchAfterLookups).length === 0 && !sortNeedsLookup;

        let query = selectedModel.aggregate([
            // first add $text because it needs to be in the first pipeline
            ...fQuery.$text ? [{
                $match : {
                    $text: {
                        $search: fQuery.$text.$search, 
                        $diacriticSensitive: fQuery.$text.$diacriticSensitive,
                        $caseSensitive: fQuery.$text.$caseSensitive, 
                    } 
                },
            }] : [],
            ...Object.keys(matchBeforeLookups).length > 0 ? [{ $match: matchBeforeLookups }] : [],
            ...pageFirst ? pageStages : [],
            // add all resolved lookups
            ...neededLookups.map(({ stage }) => stage),
            ...Object.keys(matchAfterLookups).length > 0 ? [{ $match: matchAfterLookups }] : [],
            ...pageFirst ? [] : pageStages,
            // add all given pipelines from the functions argument
            ...options?.aggregationPipeline ? options.aggregationPipeline : [],
        ]);
        
        return query;
    }

    /**
     * The stored path of the referenced ids at `fieldKey` of a collection, for a backwards lookup:
     * `<fieldKey>._objectId` when the field is a referenceMultiple or a list of them, the key itself
     * for a plain reference (or a collection whose schema is not registered).
     */
    private _referenceIdPath(collectionName: string, fieldKey: string): string {
        let schema: SchemaBase | undefined = this._schemas.get(collectionName);
        let field: unknown;
        for (const segment of fieldKey.split(".")) {
            field = schema?.fields[segment];
            schema = field instanceof FieldMultiple || !isOfType<IFieldWithSubFields>(field, "getSubSchema") ? undefined : field.getSubSchema();
        }
        const items = field instanceof FieldMultiple ? field.getSubSchema().fields.items : field;
        return items instanceof FieldReferenceMultiple ? `${fieldKey}.${REFERENCE_MULTIPLE_ID_KEY}` : fieldKey;
    }

    /**
     * Splits a match query into the part that only touches stored fields and
     * the part that touches fields a $lookup produces. A logical operator
     * ($or, $and, $nor, $expr, …) goes to the second part as soon as anything
     * inside it mentions a looked-up field — by key path or as a `$field`
     * reference — because its branches cannot be split.
     */
    private _splitMatchByLookups(query: FilterQuery, lookupFields: string[]): { before: FilterQuery; after: FilterQuery } {
        const before: FilterQuery = {};
        const after: FilterQuery = {};
        if (lookupFields.length === 0) {
            return { before: query, after };
        }

        for (const [key, value] of Object.entries(query)) {
            (mentionsField(value, lookupFields, key) ? after : before)[key] = value;
        }
        return { before, after };
    }

    /**
     * Creates a new Schema
     *
     * @param {string} collectionName
     * @param {SchemaBase} schema
     * @return {*}
     * @memberof MongoAdapter
     */
    public async createSchema(collectionName: string, schema: SchemaBase, store: StorageTarget = "main", options?: IStorageSchemaOptions) {
        const indexes: Array<IStorageIndexSpec> = [];
        // The indexes are herp's own and reconciled below (mongoIndexReconcile), never by
        // mongoose's autoIndex on model init — so the mongoose schema declares none.
        const mongooseSchema = new Mongoose.Schema<Mongoose.Document<IValues>>(this._convertToSchema(schema, [], undefined, indexes), { autoIndex: false });
        const newModel = await this._connectionFor(store).model(collectionName, mongooseSchema) as Mongoose.Model<Mongoose.Document<IValues>>;
        this._modelsFor(store).set(collectionName, newModel);
        this._schemasFor(store).set(collectionName, schema);
        this._indexBuilds.set(collectionName, this._buildIndexes(newModel, collectionName, this._wantedIndexes(schema, indexes, options), store));
    }

    /** Resolves once the index build of a collection has finished (tests / tooling; boot never waits). */
    public async awaitIndexBuild(collectionName: string): Promise<void> {
        await this._indexBuilds.get(collectionName);
    }

    /**
     * The indexes a collection wants, all named by herp:
     * - one per field-level `index` / `unique` (collected by _convertToSchema). A unique index is
     *   PARTIAL on "field present with a value of its type", so optional unique fields never
     *   collide on missing/null. Named `herp_<path>`; before herp named them they were `<path>_1`.
     * - the default list index: the list query filters on tenant and `deleted`, sorted newest first
     *   with `_id` as tiebreak (withIdTiebreak) — equality, sort, range, in that order.
     * - the wildcard full-text index, unless the storage options leave it off.
     */
    private _wantedIndexes(schema: SchemaBase, specs: ReadonlyArray<IStorageIndexSpec>, options?: IStorageSchemaOptions): Array<IWantedIndex> {
        const wanted: Array<IWantedIndex> = specs.map((spec) => {
            const indexOptions = indexOptionsOf(spec);
            return {
                name: `${HERP_INDEX_PREFIX}${spec.path}`,
                key: { [spec.path]: 1 },
                legacyName: `${spec.path}_1`,
                ...indexOptions.unique ? { unique: true } : {},
                ...indexOptions.partialFilterExpression ? { partialFilterExpression: indexOptions.partialFilterExpression as Record<string, unknown> } : {},
            };
        });
        const fields = schema.fields;
        if (fields.updatedAt && fields.deleted) {
            wanted.push({
                name: LIST_INDEX_NAME,
                key: { ...fields.tenant ? { tenant: 1 } : {}, updatedAt: -1, _id: -1, deleted: 1 },
            });
        }
        if (options?.textIndex !== false) {
            wanted.push({ name: TEXT_INDEX_NAME, key: { "$**": "text" } });
        }
        return wanted;
    }

    /**
     * Reconciles the collection's herp indexes in the background (mongoIndexReconcile): missing ones
     * are built, changed ones rebuilt, ones nobody asks for dropped, failures go to the system log.
     * A designer save that leaves the wanted set unchanged skips the round trips. The changes go to
     * the console through `_indexChanges`, one line per action for all collections.
     */
    private async _buildIndexes(model: Mongoose.Model<Mongoose.Document<IValues>>, collectionName: string, wanted: Array<IWantedIndex>, store: StorageTarget): Promise<void> {
        const key = `${store}:${collectionName}`;
        const signature = JSON.stringify(wanted);
        if (this._reconciledIndexes.get(key) === signature) { return; }
        try {
            this._indexChanges.add(collectionName, await reconcileIndexes(model.collection as unknown as Mongoose.mongo.Collection, collectionName, wanted));
            this._reconciledIndexes.set(key, signature);
        } catch (error) {
            consoleError(`MongoAdapter: index reconcile failed on "${collectionName}": ${(error as Error).message}`);
        }
    }

    /**
     * Re-registers an existing collection's mongoose model with a new schema
     * shape. Used when the entity definition changes at runtime (e.g. a new
     * field is added via the form designer) — Mongoose's internal model cache
     * would otherwise throw OverwriteModelError on a second `model(name, ...)`
     * call, and silently strip unknown fields on writes against the stale
     * model. Falls through to `createSchema` when the model isn't registered
     * yet so callers can use this as an idempotent upsert.
     */
    public async updateSchema(collectionName: string, schema: SchemaBase, options?: IStorageSchemaOptions) {
        if (this._models.has(collectionName)) {
            this._db.deleteModel(collectionName);
            this._models.delete(collectionName);
            this._schemas.delete(collectionName);
        }
        await this.createSchema(collectionName, schema, "main", options);
    }

    /**
     * Fetches one entry by an id
     *
     * @param {string} collectionName
     * @param {string} id
     * @param {*} [fieldsToReturn]
     * @param {boolean} [populate=true]
     * @return {*}
     * @memberof MongoAdapter
     */
    public async findDocumentById(
        collectionName: string,
        id: string,
        fieldsToReturn?: any,
        populate?: Populate,
        store: StorageTarget = "main",
        schema?: SchemaBase,
    ) {
        const dbId = this._convertToMongoId(id);

        // Virtual (referenceBackwards) fields only materialize through the
        // list aggregation's $lookups — a plain findById returns the record
        // WITHOUT them, diverging from list reads (this broke e.g. the
        // reference widget's client-side re-check of a selected value whose
        // filter matches on a backwards field). When the caller provides the
        // schema and it carries virtual fields, read through the same
        // aggregation. fieldsToReturn keeps the lean fast path (projection
        // semantics stay untouched there).
        if (schema && !fieldsToReturn && this._hasVirtualFields(schema)) {
            const aggregation = this._createAggregation(collectionName, schema, { _id: dbId }, { store });
            const results: IValues[] = await timed("db", () => aggregation.exec());
            let result: IValues | undefined = results[0];
            if (populate && result) {
                result = (await this._populate([result], collectionName, populate))[0];
            }
            if (result === undefined || result === null) {
                throw this._notFound(collectionName, id);
            }
            return this._removeMongoId(result);
        }

        const selectedModel = this._modelsFor(store).get(collectionName);
        let query = selectedModel.findById(dbId, fieldsToReturn ? { fieldsToReturn } : null).lean();
        let mongooseResults: IValues = await timed("db", () => query.exec());
        let result: IValues = mongooseResults;

        if (populate) {
            result = (await this._populate([mongooseResults], collectionName, populate))[0];
        }
        
        if (result === null) {
            throw this._notFound(collectionName, id);
        }

        return this._removeMongoId(result);
    }

    /** True when the schema carries virtual (referenceBackwards) fields —
     *  directly or as a multiple's items (same detection the aggregation
     *  lookup builder uses). */
    private _hasVirtualFields(schema: SchemaBase): boolean {
        return Object.values(schema.fields).some((field) =>
            field.storageType === StorageTypes.Virtual
            || (field.storageType === StorageTypes.Array && isOfType<FieldMultiple>(field, "getSubSchema")
                && field.getSubSchema()?.fields?.items.storageType === StorageTypes.Virtual));
    }

    /**
     * Fetches content entries of the given entity
     *
     * @param {string} collectionName
     * @param {FilterQuery} [filterQuery={}]
     * @param {{limit?: number, skip?: number, sort?: any, fieldsToReturn?: any}} [args]
     * @param {boolean} [populate=true]
     * @return {*}
     * @memberof MongoAdapter
     */
    public async findDocuments(
        collectionName: string,
        schema: SchemaBase,
        args?: { limit?: number; skip?: number; sort?: any; fieldsToReturn?: any, filter?: Filter, populate?: Populate, store?: StorageTarget },
    ) {
        const store: StorageTarget = args?.store ?? "main";

        const fQuery: FilterQuery = {
            deleted: {$ne: true},
            ...this._toFilterQuery(args?.filter, "findDocuments"),
        };
        
        const query = this._createAggregation(collectionName, schema, fQuery, {store, page: {
            sort: args?.sort ? withIdTiebreak(args.sort) : undefined,
            skip: args?.skip,
            limit: args?.limit,
        }});

        const mongooseResults = await this._execTolerantOfMissingTextIndex(collectionName, fQuery, () => timed("db", () => query.exec()), []);

        let results: IValues[] = mongooseResults;

        if (args?.populate) {
            results = await this._populate(mongooseResults, collectionName, args.populate);
        }

        return results.map(item => this._removeMongoId(item));
    }

    /**
     * The hids of the documents a query matches — the same filter/sort path as
     * `findDocuments`, projected to `_id` only, so a "select all matching"
     * over thousands of records never materializes the records.
     */
    public async findDocumentIds(
        collectionName: string,
        schema: SchemaBase,
        args?: { limit?: number; skip?: number; sort?: any; filter?: Filter; store?: StorageTarget },
    ): Promise<string[]> {
        const store: StorageTarget = args?.store ?? "main";

        const fQuery: FilterQuery = {
            deleted: {$ne: true},
            ...this._toFilterQuery(args?.filter, "findDocumentIds"),
        };

        const query = this._createAggregation(collectionName, schema, fQuery, {store, page: {
            sort: args?.sort ? withIdTiebreak(args.sort) : undefined,
            skip: args?.skip,
            limit: args?.limit,
        }, aggregationPipeline: [
            // Records persist their full hid next to `_id` (see _addMongoId).
            { $project: { _hid: 1 } },
        ]});

        const results: Array<{ _hid: unknown }> = await this._execTolerantOfMissingTextIndex(collectionName, fQuery, () => timed("db", () => query.exec()), []);
        return results.map(item => String(item._hid));
    }

    /**
     * Runs a query; a `$text` condition on a collection without a text index (an entity the search
     * engine covers no longer carries one) finds nothing instead of failing the request — logged
     * as a warning, because the caller should search through `q`.
     */
    private async _execTolerantOfMissingTextIndex<T>(collectionName: string, query: FilterQuery, run: () => Promise<T>, empty: T): Promise<T> {
        try {
            return await run();
        } catch (error) {
            if (!isMissingTextIndex(error, query)) { throw error; }
            SystemLogMessageService.getInstance().log({
                message: `A $text filter on "${collectionName}" found nothing: the collection has no full-text index (its entity is searched through the search engine — use the free-text search q).`,
                variant: "warning",
                source: "server",
                category: "data",
            });
            return empty;
        }
    }

    /**
     * A built filter's fields as a Mongo filter query (hids → ObjectIds, empty conditions dropped,
     * empty `$in` sets kept). The one conversion every filtered find, count and hard delete uses.
     */
    private _toFilterQuery(filter: Filter | undefined, method: string): FilterQuery {
        if (!filter) {
            return {};
        }
        this._assertBuiltFilter(filter, method);
        const filterValuesChanged: IValues = this._addMongoId(filter);
        // The value walk visits leaves only, and an empty set has none (see emptyInPaths).
        for (const path of emptyInPaths(filter.values.fields, ["fields"])) {
            setInShapeOf(filterValuesChanged, path, [], filter.values);
        }
        const filterValues: IValues = {};
        if (filterValuesChanged.fields) {
            for (const [key, value] of Object.entries(filterValuesChanged.fields)) {
                const omittedValue = typeof value === "object" && !(value instanceof Mongoose.Types.ObjectId)  ? withoutIdLeftovers(value as IValues) : value;
                if (typeof omittedValue === "object" && Object.keys(omittedValue).length === 0) {
                    continue;
                }

                filterValues[key] = omittedValue;
            }
        }
        return filterValues;
    }

    /**
     * Returns the amount of documents, fetched by a query
     *
     * @param {string} collectionName
     * @param {FilterQuery} [filterQuery={}]
     * @return {*}  {Promise<number>}
     * @memberof MongoAdapter
     */
    public async countDocuments(collectionName: string, schema: SchemaBase, filterQuery?: Filter, store: StorageTarget = "main"): Promise<number> {

        // A built filter with EMPTY fields walks to no values at all — legal
        // match-all, like on findDocuments.
        let fQuery: FilterQuery = {
            deleted: {$ne: true},
            ...this._toFilterQuery(filterQuery, "countDocuments"),
        };

        const query = this._createAggregation(collectionName, schema, fQuery, {store, aggregationPipeline: [
            {
                $count: "length",
            }
        ],
        isDocumentCount: true,
        });

        const mongooseResults: Array<{ length: number }> = await this._execTolerantOfMissingTextIndex(collectionName, fQuery, () => timed("db", () => query.exec()), []);

        return mongooseResults.length === 1 ? mongooseResults[0].length : 0;
    }

    /**
     * Creates a new entry of the given entity and returns the id of the created document
     *
     * @param {string} collectionName
     * @param {IValues} data
     * @return {*}  {Promise<string>}
     * @memberof MongoAdapter
     */
    public async createDocument(collectionName: string, baseCollection: BaseCollection, store: StorageTarget = "main"): Promise<IValues> {
        const selectedModel = this._modelsFor(store).get(collectionName);
        // transforms _hid to _id
        let data = this._addMongoId(baseCollection);

        const resultOfCreation = await this._guardUnique(collectionName, () => timed("db", () => selectedModel.create(data)));

        const resultWithoutId = this._removeMongoId(resultOfCreation.toObject<IValues>());
        return resultWithoutId;
    }

    /** Runs a write, raising a unique-index refusal as {@link UniqueViolationError} (see uniqueViolationOf). */
    private async _guardUnique<T>(collectionName: string, write: () => Promise<T>): Promise<T> {
        try {
            return await write();
        } catch (error) {
            throw uniqueViolationOf(error, collectionName) ?? error;
        }
    }

    /** The error of a read or write whose record does not exist — the same for each of them. */
    private _notFound(collectionName: string, id: string): NotFoundError {
        return new NotFoundError({ message: `No content found for this request: ${collectionName} and id: ${id}` });
    }

    /**
     * Updates existing data of the given entity
     *
     * @param {string} collectionName
     * @param {string} id
     * @param {IValues} data
     * @memberof MongoAdapter
     */
    public async updateDocumentById(collectionName: string, id: string, baseCollection: BaseCollection, options?: { expect?: IWriteExpectation }): Promise<IValues> {
        const selectedModel = this._models.get(collectionName);
        let dataToUpdate = this._addMongoId(baseCollection);
        const mongoId = this._convertToMongoId(id);
        // Optimistic concurrency: replace only while the record still holds the expected values
        // (an absent key matches null, which also matches a missing field).
        const expected: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(options?.expect ?? {})) {
            expected[key] = value === undefined || value === null ? null : { $eq: value };
        }

        const resultOfUpdate = await this._guardUnique(collectionName, () => timed("db", () =>
            selectedModel.findOneAndReplace({ ...expected, _id: { $eq: mongoId } }, dataToUpdate, { overwrite: true, new: true })));
        // No upsert: a missing record is replaced by nothing and answered like a read of it; an
        // existing one that no longer matches the expectation lost a race.
        if (!resultOfUpdate) {
            if (Object.keys(expected).length > 0 && await timed("db", () => selectedModel.exists({ _id: { $eq: mongoId } }))) {
                throw new WriteConflictError({ collection: collectionName, id });
            }
            throw this._notFound(collectionName, id);
        }

        return this._removeMongoId(resultOfUpdate.toObject<IValues>());
    }

    /**
     * Deletes an Entry by setting the deleted flag to true
     *
     * @param {string} collectionName
     * @param {string} id
     * @memberof MongoAdapter
     */
    public async deleteDocumentById(collectionName: string, id: string): Promise<IValues> {
        const dbId = this._convertToMongoId(id);
        const selectedModel = this._models.get(collectionName);
        const deletedDocument = await timed("db", () => selectedModel.findByIdAndUpdate({ _id: dbId }, { $set: { deleted: true } }));
        if (!deletedDocument) {
            throw this._notFound(collectionName, id);
        }
        return deletedDocument.toObject<IValues>();
    }


    /**
     * Deletes an Entry completely from the database
     *
     * @param {string} collectionName
     * @param {string} id
     * @memberof MongoAdapter
     */
    public async deleteDocumentHardById(collectionName: string, id: string, store: StorageTarget = "main") {
        const dbId = this._convertToMongoId(id);
        const selectedModel = this._modelsFor(store).get(collectionName);
        await timed("db", () => selectedModel.deleteOne({ _id: dbId }));
    }

    /**
     * Deletes entries completely from the database by a filter
     *
     * @param {string} collectionName
     * @param {string} id
     * @memberof MongoAdapter
     */
    public async deleteDocumentHard(collectionName: string, filterSet: Filter, store: StorageTarget = "main") {

        const filter: FilterQuery = this._toFilterQuery(filterSet, "deleteDocumentHard");

        // A hard delete over an EMPTY filter would wipe the whole collection.
        // No caller legitimately wants that through this method (they build
        // narrowing filters) — refuse loudly instead of matching all.
        if (Object.keys(filter).length === 0) {
            throw new DataError({
                message: `MongoAdapter.deleteDocumentHard on "${collectionName}" received an empty filter — refusing to hard-delete the whole collection.`,
                source: "MongoAdapter",
            });
        }

        const selectedModel = this._modelsFor(store).get(collectionName);
        await timed("db", () => selectedModel.deleteMany(filter));
    }
}

export default MongoAdapter;
