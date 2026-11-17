import type { IBundle } from "../bundles/Bundle.js";
import type { IEntityPopulated } from "../entities/Entity.js";
import type { ISchemaValidationOptions, PreparedFieldValues, RecordReader } from "../schemas/ISchema.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { Populate } from "../schemas/Population.js";
import type { Hid } from "herp-types";
import { isHidOfType } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import { ValidationMode } from "../schemas/ISchema.js";
import MongoAdapter, { type IStorageSchemaOptions } from "../../adapters/MongoAdapter.js";
import BundleService from "../bundles/BundleService.js";
import Entity from "../entities/Entity.js";
import EntityService from "../entities/EntityService.js";
import Resolver from "../resolver/Resolver.js";
import { populateByLevel } from "../schemas/SchemaUtils.js";
import Filter from "../filters/Filter.js";
import FilterService from "../filters/FilterService.js";
import { isOfType } from "../utils/helper.js";
import EventLogService from "../eventLogs/EventLogService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import Content  from "./Content.js";
import ContentSchema from "./ContentSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import SchemaCache from "../schemas/SchemaCache.js";
import { timedSync } from "../utils/requestTiming.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { mapWithConcurrency } from "../utils/concurrency.js";
import { releaseCounterDraws } from "../counters/counterDraws.js";
import type { IWriteExpectation } from "../../adapters/StorageAdapter.js";

/**
 * @file The content store: one schema per entity, and the reads and writes of content records
 * through the storage adapter (create, update with a strict re-validation, an optional
 * optimistic-concurrency expectation and an optional reader for its own preparation pass, which
 * runs as a write to a stored record, find, count). Defaults are filled only when a record is
 * created: an update's re-validation and every read leave an absent value absent. A default added
 * later reaches the older records through a setDefault migration. A read builds what the database
 * returned with `primeResolver`: the records the storage populated and the backwards lookups are
 * staged in the Resolver cache, so populating them afterwards reads none of them again. A schema
 * rebuilt at runtime drops the filter schemas built from its old fields.
 */

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class ContentService {
    private static instance: ContentService;

    private _contentSchemas: Array<ContentSchema> = []; // first implementation that this app holds it's own schemas. can be maybe moved to SchemaService (maybe get problems with recursive imports)

    public static getInstance(): ContentService {
        if (!ContentService.instance) {
            ContentService.instance = new ContentService();
        }

        return ContentService.instance;
    }

    public async init() {
        // creates Content instances from all available entities
        const entities: Array<Entity> = EntityService.getInstance().getEntities().data;

        // The entities are independent of each other: their field population
        // overlaps instead of running one after another (boot time). The
        // schemas register in entity order once all are built, so the list
        // stays deterministic.
        const built = await mapWithConcurrency(entities, 8, async (entity) => {
            try {
                // populate fields but prevent resolving of field widgets. This will lead into validation errors on ContentSchema creation!
                let populatedEntity = await populateByLevel({data: entity, noFieldWidgets: true}) as IEntityPopulated;
                const bundle = await Resolver.resolve("Bundle", entity.bundle);
                return { schema: new ContentSchema(populatedEntity.fields, bundle.name, entity.name), bundleName: bundle.name };
            } catch (e) {
                this._reportInvalidSchema(entity.name, e);
                return undefined;
            }
        });

        for (const entry of built) {
            if (!entry) { continue; }
            this._contentSchemas.push(entry.schema);
            SchemaService.getInstance().setSchemaGeneric(entry.schema); // send custom schemas over to SchemaService cause other parts of this software using this api.

            // Send Schema to MongoDB to create MongoDB Schemas
            MongoAdapter.getInstance().createSchema(this._getCollectionName(entry.bundleName, entry.schema.entity), entry.schema, "main", this._storageOptions(entry.bundleName, entry.schema.entity));
        }
    }


    /**
     * Rebuild every content schema from the entities currently registered, without a restart.
     *
     * Not {@link rebuildRegistry}, because a content schema is more than an array entry: each one
     * owns a mongoose model, and `init()` registers those with `createSchema`, which throws
     * OverwriteModelError the second time. {@link refreshSchema} already does the deregister-and-
     * register dance for one entity and inserts it when it is new, so a reload is that, per entity —
     * and entities that disappeared drop out because the list is rebuilt from EntityService.
     *
     * Best-effort per entity, like init(): one entity whose fields do not resolve must not cost the
     * others their model.
     */
    public async reload(): Promise<void> {
        const entities = EntityService.getInstance().getEntities().data;
        const wanted = new Set<string>();

        for (const entity of entities) {
            const bundleName = BundleService.getInstance().getBundleById(entity.bundle.toString())?.name;
            if (!bundleName) {
                continue;
            }
            wanted.add(`${bundleName}/${entity.name}`);
            try {
                await this.refreshSchema(bundleName, entity.name);
            } catch (e) {
                // A reload runs after an app install or a configuration change: the entity it fails
                // for is usually the one that just arrived, and nothing else would say so.
                const kept = this._contentSchemas.some((schema) => schema.bundle === bundleName && schema.entity === entity.name);
                this._reportInvalidSchema(entity.name, e, kept);
            }
        }

        // An entity that is gone leaves its schema behind otherwise, and a stale schema still answers
        // reads for a collection nothing writes to any more.
        for (let index = this._contentSchemas.length - 1; index >= 0; index--) {
            const schema = this._contentSchemas[index];
            if (!wanted.has(`${schema.bundle}/${schema.entity}`)) {
                this._contentSchemas.splice(index, 1);
            }
        }
    }

    /**
     * Rebuilds the cached ContentSchema + mongoose model for a single entity.
     * Must run after the entity's field set changes at runtime (e.g. a field
     * was added/removed via the form designer, or a field's type changed via
     * the field editor). Without it both the `_contentSchemas` cache and the
     * Mongoose model the next save uses keep the old shape — unknown fields
     * are stripped on write, and the user-visible symptom is that newly added
     * fields silently lose their value until the API process is restarted.
     */
    public async refreshSchema(bundleName: string, entityName: string): Promise<void> {
        const entity = EntityService.getInstance().getEntities().data
            .find(e => e.name === entityName
                && BundleService.getInstance().getBundleById(e.bundle.toString()).name === bundleName);

        if (!entity) {
            throw new Error(`Cannot refresh content schema: entity ${bundleName}/${entityName} not found`);
        }

        const populatedEntity: IEntityPopulated = await populateByLevel({data: entity, noFieldWidgets: true}) as IEntityPopulated;
        const newSchema = new ContentSchema(populatedEntity.fields, bundleName, entityName);

        // Replace cached ContentSchema in-place so callers holding `_getSchema`
        // results from before the refresh don't see a dangling old instance.
        const idx = this._contentSchemas.findIndex(s => s.bundle === bundleName && s.entity === entityName);
        if (idx >= 0) {
            this._contentSchemas[idx] = newSchema;
        } else {
            this._contentSchemas.push(newSchema);
        }

        // SchemaService keyed by schema.name — same name overwrites the previous generic.
        SchemaService.getInstance().setSchemaGeneric(newSchema);
        // The filter schemas were built from the old fields.
        FilterService.getInstance().forget(newSchema.name);

        // Deregister + re-register the mongoose model. Mongoose throws
        // OverwriteModelError on a second `model(name, …)` call otherwise.
        await MongoAdapter.getInstance().updateSchema(
            this._getCollectionName(bundleName, entityName),
            newSchema,
            this._storageOptions(bundleName, entityName),
        );
    }

    /**
     * An entity whose content schema does not build stays registered without one: every later read
     * fails with "Schema ... does not exist", far from the cause. The cause goes where an operator
     * looks, the system log, not only to the console — at boot and on a reload alike.
     *
     * @param kept a reload that fails leaves the schema the entity had before in place
     */
    private _reportInvalidSchema(entityName: string, e: unknown, kept = false): void {
        const outcome = kept
            ? `The content schema of the entity "${entityName}" could not be rebuilt and stays as it was`
            : `The entity "${entityName}" has no valid content schema`;
        SystemLogMessageService.getInstance().log({
            message: `${outcome}: ${e instanceof Error ? e.message : String(e)}`,
            variant: "error",
            source: "server",
            category: "administration",
            readableOnUi: false,
            details: e instanceof Error ? e.stack : undefined,
        });
    }

    /**
     * How an entity's collection is stored beyond its schema: an entity the search engine covers
     * (`search.enabled`) sends its free-text search there, so it needs no Mongo full-text index —
     * the one index that pays on every write for every string of every record.
     */
    private _storageOptions(bundleName: string, entityName: string): IStorageSchemaOptions {
        const search = EntityService.getInstance().getEntityByName(bundleName, entityName)?.values.search as { enabled?: boolean } | undefined;
        return { textIndex: search?.enabled !== true };
    }

    private _getSchema(bundleId: string | Hid<"Bundle"> | IBundle, entity: string) {
        // bundleId is one of: populated IBundle (has `_hid`), hid string
        // ("Bundle.xxx"), bundle name ("system"), or a legacy String-
        // wrapper instance (collapsed via String()).
        const bundleStr = isOfType<IBundle>(bundleId, "_hid")
            ? String(bundleId._hid)
            : String(bundleId);
        const bundle = isOfType<IBundle>(bundleId, "_hid")
            ? BundleService.getInstance().getBundleById(bundleStr)
            : isHidOfType(bundleStr, "Bundle")
                ? BundleService.getInstance().getBundleById(bundleStr)
                : BundleService.getInstance().getBundleByName(bundleStr);

        if (!bundle) {
            throw new Error(`Error: Wrong data! Bundle ${bundleStr} does not exist.`);
        }

        const schema = this._contentSchemas.find(currentSchema => currentSchema.bundle === bundle.name && currentSchema.entity === entity);

        if (!schema) {
            throw new Error(`Error: Wrong data! Schema with Bundle ${bundleStr} and Entity ${entity} does not exist.`);
        }

        return schema;
    }

    private _getCollectionName(bundleId: string | Hid<"Bundle">, entity: string): string {
        const bundleStr = String(bundleId);
        const bundle = isHidOfType(bundleStr, "Bundle") ? BundleService.getInstance().getBundleById(bundleStr) : BundleService.getInstance().getBundleByName(bundleStr);
        return `${bundle.name}__${entity}`;
    }
    

    /**
     * Returns all content schemas created from entities
     *
     * @return {*}  {Array<ContentSchema>}
     * @memberof ContentService
     */
    getContentSchemas(): Array<ContentSchema> {
        return this._contentSchemas;
    }

    /** The storage collection a content schema's records live in. */
    getCollectionName(schema: ContentSchema): string {
        return this._getCollectionName(schema.bundle, schema.entity);
    }


    /**
     * Returns all content schemas created from entities
     *
     * @return {*}  {Array<ContentSchema>}
     * @memberof ContentService
     */
    getContentSchemaByName(bundle: string | Hid<"Bundle">, entity: string): ContentSchema {
        return this._getSchema(bundle, entity);
    }


    /**
     * saves content data by its content identification combination of bundle and entity.
     *
     * @param {string} bundle for the name bundle is necessary
     * @param {string} entity for the name entity is necessary
     * @param {*} data the data to save. This must be in structure like the schema of the referenced entity.
     * @return {*}  {Content}
     * @memberof ContentService
     */
    async create(data: Content): Promise<Content> {
        await MongoAdapter.getInstance().createDocument(this._getCollectionName(data.bundle, data.entity), data);

        return data;
    }


    /**
     * saves content data by its content identification combination of bundle and entity.
     *
     * @param {string} bundle for the name bundle is necessary
     * @param {string} entity for the name entity is necessary
     * @param {*} data the data to save. This must be in structure like the schema of the referenced entity.
     * @param options.readRecord how the user whose request drives the write reads a record its own
     *   preparation pass follows (see RecordReader): a delete or a kanban move hands it in, so a serial
     *   still missing on the record is generated from what that user may read, and stays missing when
     *   their read withholds what it needs (the pass is one for a stored record, `existingRecord`).
     *   Without it the pass reads with system context (server code writing its own records). Unused
     *   when the caller hands its pass in (`prepared`).
     * @return {*}  {Content}
     * @memberof ContentService
     */
    async update(id: string, content: Content, options?: { prepared?: PreparedFieldValues; schemaCache?: SchemaCache; expect?: IWriteExpectation; readRecord?: RecordReader }): Promise<Content> {
        const schema = this._getSchema(content.bundle, content.entity);
        if (schema) {
            // One preparation pass for both validations — fields with a runtime
            // schema (see Schema.prepare) would otherwise fail this strict
            // re-validation, and resolving twice would re-read the source. A
            // caller that already prepared (ContentResolver.updateContent) hands
            // its pass down, so one REST update resolves each source only once.
            // A pass of our own is a write's pass: it draws the counter numbers of generated
            // values still missing (kanban weights of older records), and gives them back when
            // the update fails. A caller's pass is the caller's to give back (writeWithCounters).
            // It reads the records it follows as the caller's user does (`readRecord`), if any, and
            // is a pass for a stored record: what that read withholds leaves a missing serial missing.
            const ownPass = options?.prepared === undefined;
            const prepared = options?.prepared ?? await schema.prepare(content.values, undefined, { allocateCounters: true, readRecord: options?.readRecord, existingRecord: true });
            // Shared across both builds: runtime sub-schemas are constructed once
            // per operation instead of once per build (see the fields' cacheKey).
            const schemaCache = options?.schemaCache ?? new SchemaCache();
            let contentUpdated: IValues;
            try {
                // Defaults are not filled in again: a field the update emptied stays empty.
                const contentToUpdate = schema.build(content.values, undefined, { prepared, schemaCache, applyDefaults: false });
                // `expect`: optimistic concurrency, the write fails with a WriteConflictError when
                // another write changed one of those values since the caller read the record.
                contentUpdated = await MongoAdapter.getInstance().updateDocumentById(this._getCollectionName(content.bundle, content.entity), id, contentToUpdate,
                    options?.expect ? { expect: options.expect } : undefined);
            } catch (error) {
                if (ownPass) { await releaseCounterDraws(prepared); }
                throw error;
            }
            return schema.build(contentUpdated, undefined, { prepared, schemaCache, applyDefaults: false }); // No SaveLoad here because the freshly updated content has to be valid strict!
        } else {
            throw new Error("Schema not found");
        }
    }

    /**
     * Returns a single Content by its HerpID.
     *
     * @param {HerpId} id the id of the content to fetch
     * @param {ContentSchema} [schema]
     * @return {*} 
     * @memberof ContentService
     */
    async getByHerpId(id: HerpId, validationOptions?: {validationMode: ValidationMode}) {
        const types = id.getType().split('__');
        if (types[0] !== 'Content') {
            throw new Error(`Error: This id ${id.toString()} is not a Content`);
        }
        const bundle = types[1];
        const entity = types[2];
        const validation = validationOptions ? validationOptions : { validationMode: ValidationMode.saveRead}; // SaveLoad means to validate required fields that are not in the database as valid. This case is when a admin adds a required field to existing content.
        const contentSchema = this._getSchema(bundle, entity);
        // Schema handed down so virtual (backwards) fields resolve like list reads.
        const content = await MongoAdapter.getInstance().findDocumentById(
            this._getCollectionName(bundle, entity), id.toString(), undefined, undefined, "main", contentSchema);
        // What the database returned: its looked-up records may be staged (see primeResolver).
        return contentSchema.build(content, undefined, { ...validation, primeResolver: true });
    }

    /**
     * Returns a single Content by its id and identification combination of bundle and entity.
     *
     * @param {string} bundle the bundle name of the identification
     * @param {string} entity the entity name of the identification
     * @param {string} id the id of the content to fetch
     * @return {*}  {Content}
     * @memberof ContentService
     */
    async getByNameAndId(args: {bundle: string, entity: string, id: string,  validationOptions?: {validationMode: ValidationMode} }): Promise<Content> {
        const {bundle, entity, id} = args;
        const schema = this._getSchema(bundle, entity);
        // Schema handed down so virtual (backwards) fields resolve like list reads.
        const content = await MongoAdapter.getInstance().findDocumentById(
            this._getCollectionName(bundle, entity), id, undefined, undefined, "main", schema);
        const validationOptions = args?.validationOptions ? args.validationOptions : { validationMode: ValidationMode.saveRead}; // SaveLoad means to validate required fields that are not in the database as valid. This case is when a admin adds a required field to existing content.
        // What the database returned: its looked-up records may be staged (see primeResolver).
        const output = schema.build(content, undefined, { ...validationOptions, primeResolver: true });
        return output;
    }


    /**
     * Returns a list of Content with a combination of bundle and entity naming.
     *
     * @param {string} bundle the bundle name of the identification
     * @param {string} entity the entity name of the identification
     * @param {} args the settings for the request like query stuff and validation options
     * @return {*}  {Content}
     * @memberof ContentService
     */
    static readonly DEFAULT_LIMIT = 100;

    async get(
        bundle: string,
        entity: string,
        args?: {
            limit?: number;
            skip?: number;
            sort?: IListSort;
            filter?: Filter,
            validationOptions?: ISchemaValidationOptions,
            populate?: Populate,
        }): Promise<IListResponse<Content>> {
        const schema = this._getSchema(bundle, entity);

        // Apply default limit. Use limit: 0 to explicitly bypass.
        let limit = args?.limit;
        if (limit === 0) {
            EventLogService.getInstance().emit({
                source: ["system", "content", bundle, entity],
                action: "warning",
                name: "content:unlimited-query",
                payload: { message: `Unlimited query on "${bundle}/${entity}" — this is not best practice and may cause performance issues.`, trace: new Error().stack },
            });
            limit = undefined;
        } else if (!limit || limit < 0) {
            limit = ContentService.DEFAULT_LIMIT;
        }

        // The page and its total are independent queries — run them side by side.
        const collection = this._getCollectionName(bundle, entity);
        const [contents, length] = await Promise.all([
            MongoAdapter.getInstance().findDocuments(collection, schema, {...args, limit, sort: {...args?.sort ? args.sort : {updatedAt: -1}}}),
            MongoAdapter.getInstance().countDocuments(collection, schema, args?.filter),
        ]);
        const validationOptions = args?.validationOptions ? args.validationOptions : { validationMode: ValidationMode.saveRead}; // SaveLoad means to validate required fields that are not in the database as valid. This case is when a admin adds a required field to existing content.
        const schemaCache = new SchemaCache();
        // What the database returned: the records it populated and looked up may be staged, so a
        // populated list reads none of them again (see primeResolver).
        let outputs: IListResponse<Content> = {
            data: timedSync("build", () => contents.map(content => schema.build(content, undefined, {...validationOptions, schemaCache, primeResolver: true}))),
            length,
        };

        return outputs;
    }


    /**
     * The hids of every content entry a filter matches, in sort order — never
     * the entries themselves. Backs "select all matching" in views; the caller
     * caps `limit`.
     */
    async getHids(
        bundle: string,
        entity: string,
        args: { limit: number; skip?: number; sort?: IListSort; filter?: Filter },
    ): Promise<{ data: string[]; length: number }> {
        const schema = this._getSchema(bundle, entity);
        const collection = this._getCollectionName(bundle, entity);
        const [data, length] = await Promise.all([
            MongoAdapter.getInstance().findDocumentIds(collection, schema, {...args, sort: {...args.sort ? args.sort : {updatedAt: -1}}}),
            MongoAdapter.getInstance().countDocuments(collection, schema, args.filter),
        ]);
        return { data, length };
    }


    /**
     * Returns a single Content by its id and identification combination of bundle and entity.
     *
     * @param {string} bundle the bundle name of the identification
     * @param {string} entity the entity name of the identification
     * @param {string} id the id of the content to fetch
     * @return {*}  {Content}
     * @memberof ContentService
     */
    async deleteByNameAndId(bundle: string, entity: string, id: string): Promise<Content> {
        const schema = this._getSchema(bundle, entity);
        const content = await MongoAdapter.getInstance().deleteDocumentById(this._getCollectionName(bundle, entity), id);
        return schema.build(content, undefined, { applyDefaults: false });
    }
}

// Singleton export
export default ContentService;