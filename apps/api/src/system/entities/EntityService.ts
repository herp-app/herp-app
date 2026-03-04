import type { IEntity } from "./Entity.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { IMigrationOperation } from "herp-types";
import EntitySchema from "./EntitySchema.js";
import Entity from "./Entity.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import _ from 'lodash';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import { consoleLog, deepOmit } from "../utils/helper.js";
import ValidationError from "../schemas/ValidationError.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";


/**
 * Service singleton to work with entities
 *
 * @class EntityService
 */
class EntityService {
    private static instance: EntityService;

    private entities: Array<Entity> = [];
    private _systemFields: IEntity["fields"] = {
        createdBy: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "createdBy")),
        createdAt: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "createdAt")),
        updatedBy: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "updatedBy")),
        updatedAt: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "updatedAt")),
        deleted: new ReferenceValue(SystemConfigurationService.getInstance().getHid("field", "system", "deleted")),
    };

    public static getInstance(): EntityService {
        if (!EntityService.instance) {
            EntityService.instance = new EntityService();
        }

        return EntityService.instance;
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
            this._setEntity(configuration as IEntity);
        }
    }


    /**
     * Creates or updates an entity with given data depending if the entity exists already or not.
     *
     * @param {IEntity} configuration
     * @return {*}  {Entity}
     * @memberof EntityService
     */
    private _setEntity(configuration: IEntity): Entity {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem



        let entityConfiguration = {
            ...configuration,
            fields: {
                ...configuration.fields,
                ...this._systemFields,
            }
        };
        const schema = SchemaService.getInstance().getSchema("entity");


        // validate data with the entity schema
        try {
            const newEntity = schema.build(entityConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newEntity.values)) {
                entityConfiguration = newEntity.values;
                saveBack = true;
            }


            const existingEntityArrayIndex = this.entities.findIndex(entity => entity.name === entityConfiguration.name && entity.bundle.toString() === entityConfiguration.bundle);

            if (existingEntityArrayIndex >= 0) {
                this.entities[existingEntityArrayIndex] = this.entities[existingEntityArrayIndex].schema.build(entityConfiguration, this.entities[existingEntityArrayIndex].values);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this.entities[existingEntityArrayIndex].values);
                }
                return this.entities[existingEntityArrayIndex];
            } else {
                    this.entities.push(newEntity);
                    if (saveBack) {
                        ConfigurationDAO.getInstance().set(newEntity.values);
                    }
                    return newEntity;
            }
        } catch (e) {
            consoleLog(`The configuration ${entityConfiguration.name} is not valid`, e);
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
    public async updateEntity(id: string, entityConfiguration: IEntity): Promise<Entity> {
        const existingEntityArrayIndex = this.entities.findIndex(entity => entity._hid.toString() === id);

        if (existingEntityArrayIndex < 0) {
            throw new Error(`The Entity ${entityConfiguration.name} with the id ${id} does not exist.`);
        }

        const oldEntity = this.entities[existingEntityArrayIndex];
        const bundleName = BundleService.getInstance().getBundleById(oldEntity.bundle.toString()).name;

        // Detect field changes
        const oldFields = oldEntity.fields || {};
        const newFields = entityConfiguration.fields || {};
        const operations: IMigrationOperation[] = [];

        // Lazy import to avoid circular dependency: EntityService ↔ FieldService
        const { default: FieldService } = await import("../fields/FieldService.js");

        // New fields (ignore system fields)
        for (const [name, hid] of Object.entries(newFields)) {
            if (!oldFields[name] && !this._isSystemField(name)) {
                const field = FieldService.getInstance().getFieldById(hid.toString());
                if (field) {
                    operations.push({ action: 'ensureField', params: {
                        entity: oldEntity.name, bundle: bundleName,
                        name, fieldType: field.values.fieldType, label: field.label,
                        _hid: field._hid.toString(),
                    }});
                }
            }
        }

        // Removed fields (ignore system fields)
        for (const name of Object.keys(oldFields)) {
            if (!newFields[name] && !this._isSystemField(name)) {
                operations.push({ action: 'removeField', params: {
                    entity: oldEntity.name, bundle: bundleName, name,
                }});
            }
        }

        // Create migration for field changes
        if (operations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, 'form-designer', `Update entity ${oldEntity.name}`,
                operations,
            );
        }

        // In-memory update
        this.entities[existingEntityArrayIndex] = this.entities[existingEntityArrayIndex].schema.build(entityConfiguration, this.entities[existingEntityArrayIndex].values);

        // Non-field changes (label, description) still via ConfigurationDAO
        if (operations.length === 0) {
            await ConfigurationDAO.getInstance().set(this.entities[existingEntityArrayIndex].values);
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
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            const entitiesRaw = this.entities.map(e => e.getValuesSave()); // To get filter work we need extracted raw values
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