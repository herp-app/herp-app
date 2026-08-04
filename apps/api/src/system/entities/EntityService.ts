import type { IEntity } from "./Entity.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { IMigrationOperation, IFieldMigrationDecision, Hid } from "herp-types";
import EntitySchema from "./EntitySchema.js";
import Entity from "./Entity.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import _ from 'lodash';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import ValidationError from "../schemas/ValidationError.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { buildFieldMigrationOps } from "../migrations/buildFieldMigrationOps.js";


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
            try { return BundleService.getInstance().getBundleByName(bundle)?._hid?.toString(); }
            catch { return undefined; }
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
            const entityConfig = {
                ...(configuration as IEntity),
                fields: {
                    ...(configuration as IEntity).fields,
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
            [{ action: 'ensureEntity', params: {
                name: newEntity.name, bundle: bundleName,
                label: newEntity.label, description: newEntity.description,
                _hid: newEntity._hid.toString(),
            }}],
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
        const oldFields = oldEntity.fields || {};
        const newFields = entityConfiguration.fields || {};
        const operations: IMigrationOperation[] = [];

        // Normalise a fields-map value to its hid string (hid string |
        // embedded field object | hid object).
        const fieldHidOf = (v: unknown): string => {
            if (typeof v === 'string') return v;
            if (v && typeof v === 'object' && '_hid' in v) return String((v as { _hid: unknown })._hid);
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
                    operations.push({ action: 'ensureField', params: {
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
                operations.push({ action: 'removeField', params: {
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
        // Written as its own migration, not folded into the one above. A service delivers its
        // configuration as plain ymls and ships migrations only for what those cannot express, so
        // this is the file an author takes over into the service — next to an ensureField that
        // merely repeats the yml, it could not be shipped as it stands.
        const dataOperations: IMigrationOperation[] = [];
        for (const decision of (decisions ?? []).filter((d) => d.kind === 'setDefault')) {
            dataOperations.push(...buildFieldMigrationOps(
                { ...decision, entity: decision.entity || oldEntity.name },
                { bundleName, bundleHid: oldEntity.bundle.toString() },
            ));
        }

        // Create migration for field changes. Configuration first: the data operation looks the
        // field up through the entity, so it has to be linked there before the records are touched.
        if (operations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Update entity ${oldEntity.name}`,
                operations,
            );
        }

        if (dataOperations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Backfill fields of ${oldEntity.name}`,
                dataOperations,
            );
        }

        // In-memory update
        this.entities[existingEntityArrayIndex] = this.entities[existingEntityArrayIndex].schema.build(entityConfiguration, this.entities[existingEntityArrayIndex].values);

        // Non-field changes (label, description) still via ConfigurationDAO
        if (operations.length === 0) {
            await ConfigurationDAO.getInstance().set(this.entities[existingEntityArrayIndex].values);
        }

        // Rebuild the entity's ContentSchema + mongoose model when the field
        // set changed. Without this both the cached schema in ContentService
        // and the mongoose model registered at startup keep the pre-change
        // shape, so the next content save silently strips the new field's
        // value (the user has to restart the API process to see new fields
        // accepted). Lazy import — ContentService.init runs after this
        // service exists, so a top-level import would create a circular
        // dependency.
        if (operations.length > 0) {
            const { default: ContentService } = await import("../content/ContentService.js");
            await ContentService.getInstance().refreshSchema(bundleName, oldEntity.name);
        }

        return this.entities[existingEntityArrayIndex];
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
            const entitiesRaw = this.entities.map(e => e.cloneValues()); // To get filter work we need extracted raw values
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