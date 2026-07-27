import type BaseCollection from "../system/fields/BaseCollection.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type SchemaBase from "../system/schemas/SchemaBase.js";
import type Filter from "../system/filters/Filter.js";
import type { Populate } from "../system/schemas/Population.js";
import type { StorageTarget } from "./MongoAdapter.js";

export type { StorageTarget };

/**
 * Arguments for a document list query. Adapter-agnostic: every field is a herp
 * domain type, not a driver type.
 */
export interface FindDocumentsArgs {
    limit?: number;
    skip?: number;
    sort?: any;
    fieldsToReturn?: any;
    filter?: Filter;
    populate?: Populate;
    store?: StorageTarget;
}

/**
 * The persistence contract the system layer depends on, independent of any
 * concrete database. `MongoAdapter` is the only implementation today; a future
 * `PostgresAdapter` (or similar) implements the same surface so the
 * Provider→adapter call sites need not know which store backs them.
 *
 * Deliberately excludes driver-specific escape hatches (`getNativeDb`) and
 * adapter construction/lifecycle (`init`), which stay on the concrete adapter.
 */
export interface StorageAdapter {
    createSchema(collectionName: string, schema: SchemaBase, store?: StorageTarget): Promise<void>;
    updateSchema(collectionName: string, schema: SchemaBase): Promise<void>;

    findDocumentById(
        collectionName: string,
        id: string,
        fieldsToReturn?: any,
        populate?: Populate,
        store?: StorageTarget,
        /** With a schema, virtual (backwards) fields resolve like list reads. */
        schema?: SchemaBase,
    ): Promise<IValues>;
    findDocuments(collectionName: string, schema: SchemaBase, args?: FindDocumentsArgs): Promise<IValues[]>;
    countDocuments(collectionName: string, schema: SchemaBase, filterQuery?: Filter, store?: StorageTarget): Promise<number>;

    createDocument(collectionName: string, baseCollection: BaseCollection, store?: StorageTarget): Promise<IValues>;
    updateDocumentById(collectionName: string, id: string, baseCollection: BaseCollection): Promise<IValues>;

    deleteDocumentById(collectionName: string, id: string): Promise<IValues>;
    deleteDocumentHardById(collectionName: string, id: string): Promise<void>;
    deleteDocumentHard(collectionName: string, filterSet: Filter): Promise<void>;
}
