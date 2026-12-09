import type { IEntity } from "./Entity.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { IMigrationOperation, IFieldMigrationDecision, Hid } from "herp-types";
import EntitySchema from "./EntitySchema.js";
import Entity from "./Entity.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import _ from 'lodash';
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import ValidationError from "../schemas/ValidationError.js";
import { buildQueryParameters, matchesFreeText } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { buildFieldMigrationOps } from "../migrations/buildFieldMigrationOps.js";
import { ENTITY_KEYS } from "./entityMigrationOperations.js";
import { overSystemEntity, systemEntityOf } from "./systemEntities.js";

/**
 * @file Holds the entity configurations in memory: load, list (with filter and
 * free-text `q`), create, update and delete them through the MigrationService.
 * The file an instance has of an entity the system provides in code is laid over
 * that entity on load, so it only adds to it (systemEntities).
 */


/**
 * Service singleton to work with entities
 *
 * @class EntityService
 */
class EntityService {
    private static instance: EntityService;

    private entities: Array<Entity> = [];
    private _systemFields: IEntity["fields"] = {
        createdBy: SystemConfigurationService.getInstance().getHid("field", "system", "createdBy") as Hid<"Field">,
        createdAt: SystemConfigurationService.getInstance().getHid("field", "system", "createdAt") as Hid<"Field">,
        updatedBy: SystemConfigurationService.getInstance().getHid("field", "system", "updatedBy") as Hid<"Field">,
        updatedAt: SystemConfigurationService.getInstance().getHid("field", "system", "updatedAt") as Hid<"Field">,
        deleted: SystemConfigurationService.getInstance().getHid("field", "system", "deleted") as Hid<"Field">,
    };

    public static getInstance(): EntityService {
        if (!EntityService.instance) {
            EntityService.instance = new EntityService();
        }

        return EntityService.instance;
    }

    /** Lookup an entity by its bundle name (e.g. "system") and entity name. */
    public getEntityByName(bundle: string, name: string): Entity | undefined {
        const bundleHid = (() => {
            try { return BundleService.getInstance().getBundleByName(bundle)?._hid?.toString(); } catch { return undefined; }
        })();
        return this.entities.find(e =>
            e.name === name
            && (e.bundle.toString() === bundle || (bundleHid && e.bundle.toString() === bundleHid)),
        );
    }

    /**
     * Rebuild the entities from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.entities], () => this.init());
    }

    public async init() {
        // Load system entities
        const systemEntities = SystemConfigurationService.getInstance().getConfigurationsByType("entity");
        for (const configuration of systemEntities) {
            const schema = new EntitySchema();
            schema.protectFields(configuration.protectedFields);
            try {
                let newEntity = schema.build({
                    ...configuration.configuration,
                    fields: {
                        ...(typeof configuration.configuration.fields === "object") ? configuration.configuration.fields : {},
                        ...this._systemFields,
                    }
                } as IEntity);
                this.entities.push(newEntity);
            } catch (e) {
                if (e instanceof ValidationError) {
                    e.path.push(configuration.configuration.name as string);
                }
            }
            
            
        }

        // Load entities from configurations
        const configurationService = ConfigurationService.getInstance();
        const configEntities = await configurationService.getConfigurationsByType("entity");
        for (const configuration of configEntities) {
            // The file of an entity the system provides holds what an app or the designer added to
            // it. It is laid over the system's entity, so that keeps its own fields and settings.
            const system = systemEntityOf({ bundle: String(configuration.bundle), name: String(configuration.name) });
            const merged = (system ? overSystemEntity(system, configuration) : configuration) as IEntity;
            const entityConfig = {
                ...merged,
                fields: {
                    ...merged.fields,
                    ...this._systemFields,
                }
            };
            await setConfiguration<IEntity, EntitySchema, Entity>(
                entityConfig,
                SchemaService.getInstance().getSchema("entity") as EntitySchema,
                this.entities,
                entity => entity.name === entityConfig.name && entity.bundle.toString() === entityConfig.bundle,
            );
        }
    }


    /**
     * Creates a new entity
     *
     * @param {IEntity} entityConfiguration
     * @return {*}  {Promise<Entity>}
     * @memberof EntityService
     */
    public async createEntity(entityConfiguration: IEntity): Promise<Entity> {
        const schema = SchemaService.getInstance().getSchema("entity");
        const newEntity = schema.build({
            ...entityConfiguration,
            fields: {
                ...entityConfiguration.fields,
                ...this._systemFields,
            }
        });

        const existingEntityArrayIndex = this.entities.findIndex(entity => entity.name === entityConfiguration.name && entity.bundle.toString() === entityConfiguration.bundle);

        if (existingEntityArrayIndex >= 0) {
            throw new Error(`The Entity ${newEntity.name} can not be created. The entity already exists.`);
        }

        const bundleName = BundleService.getInstance().getBundleById(newEntity.bundle.toString()).name;

        // Create and apply migration (writes YAML + tracks in DB)
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, 'form-designer', `Create entity ${newEntity.name}`,
            [this._entityOperation(newEntity, bundleName)],
        );

        // In-memory update
        this.entities.push(newEntity);
        return newEntity;
    }


    /**
     * Updates an existing entity
     *
     * @param {IEntity} entityConfiguration
     * @return {*}  {Promise<Entity>}
     * @memberof EntityService
     */
    public async updateEntity(id: string, entityConfiguration: IEntity, source: string = 'form-designer', decisions?: Array<IFieldMigrationDecision>): Promise<Entity> {
        const existingEntityArrayIndex = this.entities.findIndex(entity => entity._hid.toString() === id);

        if (existingEntityArrayIndex < 0) {
            throw new Error(`The Entity ${entityConfiguration.name} with the id ${id} does not exist.`);
        }

        const oldEntity = this.entities[existingEntityArrayIndex];
        const bundleName = BundleService.getInstance().getBundleById(oldEntity.bundle.toString()).name;

        // Detect field changes by field HID (under any key) — not by key. The
        // entity may reference a field under a fieldKey that differs from
        // field.name (editable in yml). A key-based diff would treat the same
        // field as both "removed" (old key) and "new" (name key) and emit a
        // spurious removeField + ensureField that duplicates the field.
        const oldValues = oldEntity.cloneValues();
        const oldFields = (oldValues.fields ?? {}) as IEntity["fields"];
        const newFields = entityConfiguration.fields || {};

        // In-memory update first, so the ensureEntity below carries the new values — the same order
        // FieldService.updateField uses for its own full-config ensure.
        this.entities[existingEntityArrayIndex] = oldEntity.schema.build(entityConfiguration, oldEntity.values);
        const updatedEntity = this.entities[existingEntityArrayIndex];

        // The entity's own configuration — label, description, flags, defaults. Always sent, never
        // conditional on the field diff below: `ensureEntity` is an upsert that classifies itself, so
        // an unchanged one writes no migration and announces nothing, while a changed one travels the
        // same path as every other configuration change instead of a silent write past it.
        // Identified by the name it carries on disk, not by the one that arrived: moving an entity to
        // another name is `renameEntity`'s job, and an ensure under a new name would write a second
        // file instead of moving the old one.
        const entityOperation = this._entityOperation(updatedEntity, bundleName, oldEntity.name, oldValues);

        // The field diff, kept apart from the operation above so the ContentSchema rebuild at the
        // end can still ask whether the *field set* changed — which it does not when a label did.
        const fieldOperations: IMigrationOperation[] = [];

        // Normalise a fields-map value to its hid string (hid string |
        // embedded field object | hid object).
        const fieldHidOf = (v: unknown): string => {
            if (typeof v === 'string') { return v; }
            if (v && typeof v === 'object' && '_hid' in v) { return String((v as { _hid: unknown })._hid); }
            return String(v);
        };
        const oldHids = new Set(Object.values(oldFields).map(fieldHidOf));
        const newHids = new Set(Object.values(newFields).map(fieldHidOf));

        // Lazy import to avoid circular dependency: EntityService ↔ FieldService
        const { default: FieldService } = await import("../fields/FieldService.js");

        // New fields: a field hid not referenced before, under any key.
        for (const [name, hid] of Object.entries(newFields)) {
            if (!oldHids.has(fieldHidOf(hid)) && !this._isSystemField(name)) {
                const field = FieldService.getInstance().getFieldById(fieldHidOf(hid));
                if (field) {
                    fieldOperations.push({ action: 'ensureField', params: {
                        entity: oldEntity.name, bundle: bundleName,
                        // The entity's own identity, next to its name the way bundleHid sits next to
                        // bundle: this operation changes the entity as well as the field, and the
                        // announcement for it needs something a cache can be keyed by.
                        entityHid: oldEntity._hid.toString(),
                        name, fieldType: field.values.fieldType, label: field.label,
                        _hid: field._hid.toString(),
                    }});
                }
            }
        }

        // Removed fields: a field hid no longer referenced under any key. An authored `remove`
        // decision picks whether stored values are dropped (default) or kept orphaned.
        const removeDecisions = (decisions ?? []).filter((d) => d.kind === 'remove');
        for (const [name, hid] of Object.entries(oldFields)) {
            if (!newHids.has(fieldHidOf(hid)) && !this._isSystemField(name)) {
                const decision = removeDecisions.find((d) => d.field === name);
                fieldOperations.push({ action: 'removeField', params: {
                    entity: oldEntity.name, bundle: bundleName, name,
                    entityHid: oldEntity._hid.toString(),
                    ...(decision?.kind === 'remove' && decision.strategy === 'keep' ? { strategy: 'keep' } : {}),
                }});
            }
        }

        // A field that arrived with this update and is required: every record that already exists
        // holds no value for it. The author decided in the review whether to fill them, and the
        // decision rides this PUT rather than the field's own create — a create has no hid to carry
        // it, and the fill has to happen after the field is linked under a name, which is here.
        //
        // Written as its own migration, not folded into the one above. An app delivers its
        // configuration as plain ymls and ships migrations only for what those cannot express, so
        // this is the file an author takes over into the app — next to an ensureField that
        // merely repeats the yml, it could not be shipped as it stands.
        const dataOperations: IMigrationOperation[] = [];
        for (const decision of (decisions ?? []).filter((d) => d.kind === 'setDefault')) {
            dataOperations.push(...buildFieldMigrationOps(
                { ...decision, entity: decision.entity || oldEntity.name },
                { bundleName, bundleHid: oldEntity.bundle.toString() },
            ));
        }

        // Configuration first: the data operation looks the field up through the entity, so it has to
        // be linked there before the records are touched. Always attempted — what actually changed is
        // decided by the operations themselves, and one that changes nothing writes no migration.
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Update entity ${oldEntity.name}`,
            [entityOperation, ...fieldOperations],
        );

        if (dataOperations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Backfill fields of ${oldEntity.name}`,
                dataOperations,
            );
        }

        // Rebuild the entity's ContentSchema + mongoose model when the field
        // set changed. Without this both the cached schema in ContentService
        // and the mongoose model registered at startup keep the pre-change
        // shape, so the next content save silently strips the new field's
        // value (the user has to restart the API process to see new fields
        // accepted). Lazy import — ContentService.init runs after this
        // app exists, so a top-level import would create a circular
        // dependency.
        if (fieldOperations.length > 0) {
            const { default: ContentService } = await import("../content/ContentService.js");
            await ContentService.getInstance().refreshSchema(bundleName, oldEntity.name);
        }

        return this.entities[existingEntityArrayIndex];
    }


    /**
     * The entity's own configuration as an `ensureEntity` operation — its label, description and the
     * rest of {@link ENTITY_KEYS}, never its `fields` map (the field operations own that).
     *
     * `cloneValues()` rather than `values`: the params end up in a migration yml, and only the plain
     * clone carries hids as the strings a yml can hold.
     *
     * @param previous the values before the change, on an update. A key it held that the new values
     *                 no longer carry was cleared by the user and travels as `null`, which is how the
     *                 writer is told to drop the yml key — without it, clearing a reference in the
     *                 designer would leave the old one on disk. Keys neither side has stay out of the
     *                 operation entirely, so a migration lists what happened and nothing else.
     */
    private _entityOperation(entity: Entity, bundleName: string, name: string = entity.name, previous?: IValues): IMigrationOperation {
        const values = entity.cloneValues();
        const changed = ENTITY_KEYS
            .filter((key) => values[key] !== undefined || previous?.[key] !== undefined)
            .map((key) => [key, values[key] ?? null]);

        return {
            action: 'ensureEntity',
            params: {
                name,
                bundle: bundleName,
                bundleHid: entity.bundle.toString(),
                _hid: entity._hid.toString(),
                ...Object.fromEntries(changed),
            },
        };
    }


    private _isSystemField(name: string): boolean {
        return ['createdBy', 'createdAt', 'updatedBy', 'updatedAt', 'deleted'].includes(name);
    }



    /**
     * Returns a entities with a specific id
     *
     * @return {*}  {Array<Entity>}
     * @memberof EntityService
     */
    getEntityById(id: string): Entity {
        return this.entities.find(entity => entity._hid.toString() === id);
    }



    /**
     * Returns all available entities
     *
     * @return {*}  {Array<Entity>}
     * @memberof EntityService
     */
    getEntities(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: Filter; 
        q?: string;
    }): IListResponse<Entity> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            const entitiesRaw = this.entities.map(e => e.cloneValues()) // To get filter work we need extracted raw values
                .filter(e => matchesFreeText(e, args.q));
            let cursor = query.find<IEntity>(entitiesRaw);

            const count = query.find(entitiesRaw).count();
            
            cursor.sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit);
            
            const list = cursor.all();
            
            return {
                data: _.intersectionWith(this.entities, list, (a, b) => a._hid.toString() === b._hid.toString()), // filter from result to return real instance
                length: count,
            };
        }

        return {
            data: this.entities,
            length: this.entities.length,
        };
    }
}

// Singleton export
export default EntityService;