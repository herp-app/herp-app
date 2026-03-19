import type { IFields } from "./fields/index.js";
import type { IValues } from "./BaseCollection.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { IFilter } from "../filters/Filter.js";
import type { IMigrationOperation } from "herp-types";
import { getFieldInstance } from "./fields/index.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Field  from "./Field.js";
import fieldsList from "./fields/index.js";
import SchemaBase from "../schemas/SchemaBase.js";
import ValidationError from "../schemas/ValidationError.js";
import _ from 'lodash';
import { consoleError, consoleLog } from "../utils/helper.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { registerFieldService } from "./fieldServiceAccessor.js";

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class FieldService {
    private static instance: FieldService;

    private fields: Array<Field> = [];

    public static getInstance(): FieldService {
        if (!FieldService.instance) {
            FieldService.instance = new FieldService();
            registerFieldService(FieldService.instance);
        }

        return FieldService.instance;
    }

    private constructor() {
        
    }

    public async init() {
        // Load system fields
        const systemFields = SystemConfigurationService.getInstance().getConfigurationsByType("field");
        
        for (const configuration of systemFields) {
            try {
                const field = getFieldInstance(configuration.configuration as IFields);
                for (const protectedField of configuration.protectedFields) {
                    field.protect(protectedField);
                }
                this.fields.push(field);
            } catch (e) {
                if (e instanceof ValidationError) {
                    e.path.push(configuration.configuration.name as string);
                    throw e;
                }
            }
        }


        // Load entities from configurations
        const configurationService = ConfigurationService.getInstance();
        const configFields = await configurationService.getConfigurationsByType("field");


        // It should check a dependency and if the dependency can not be resolved it should save the field in a "try later" Array. 
        // Then try all elements in the "try later" Array till the array is empty. If the array is not empty after X attempts then throw an error.

        const tryAgain: Array<{configuration: IValues, tries: number, lastError?: Error}> = [];
        for (const configuration of configFields) {
            try {
                await this._setField(configuration as IFields);
            } catch (e) {
                // Dependency failed to load
                tryAgain.push({configuration, tries: 0});
            }
        }

        const maxTries = 100;
        while (tryAgain.length > 0) {
            for (let index = tryAgain.length - 1; index >= 0; index--) {
                const nextTry = tryAgain[index];
                if (nextTry.tries > maxTries) {
                    // reached max tries. Delete from array and log error
                    tryAgain.splice(index, 1);
                    consoleError("Field failed to load", nextTry.lastError, nextTry.configuration, "Maybe caused by missing dependencies");
                    throw nextTry.lastError;
                }

                nextTry.tries++;
                try {
                    await this._setField(nextTry.configuration as IFields);
                    // if no error => success => delete from tryAgain array
                    tryAgain.splice(index, 1);
                } catch (e) {
                    nextTry.lastError = e;
                }
            }
        }
    }


    /**
     * Creates or updates a field with given data; depending if the field exists already or not.
     *
     * @param {IFields} configuration
     * @return {*}  {Field}
     * @memberof FieldService
     */
    private async _setField(configuration: IFields): Promise<Field> {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
        let fieldConfiguration = _.cloneDeep(configuration);

        // validate data with the entity schema
        try {
            const newField = getFieldInstance(fieldConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newField.getValuesSave())) {
                fieldConfiguration = newField.values;
                
                saveBack = true;
            }


            const existingFieldArrayIndex = this.fields.findIndex(field => field.name === fieldConfiguration.name && field.bundle.toString() === fieldConfiguration.bundle);

            if (existingFieldArrayIndex >= 0) {
                const newFieldValues = this.fields[existingFieldArrayIndex].schema.build(fieldConfiguration, this.fields[existingFieldArrayIndex].values);
                this.fields[existingFieldArrayIndex] = getFieldInstance(newFieldValues.values as IFields);
                if (saveBack) {
                    const bundleName = BundleService.getInstance().getBundleById(this.fields[existingFieldArrayIndex].bundle.toString()).name;
                    await MigrationService.getInstance().createAndApplyMigration(
                        bundleName, 'system', `Fix field ${this.fields[existingFieldArrayIndex].name}`,
                        [{ action: 'ensureField', params: {
                            name: this.fields[existingFieldArrayIndex].name, bundle: bundleName,
                            fieldType: this.fields[existingFieldArrayIndex].values.fieldType,
                            label: this.fields[existingFieldArrayIndex].label,
                            _hid: this.fields[existingFieldArrayIndex]._hid.toString(),
                        }}],
                    );
                }
                return this.fields[existingFieldArrayIndex];
            } else {
                    this.fields.push(newField);
                    if (saveBack) {
                        const bundleName = BundleService.getInstance().getBundleById(newField.bundle.toString()).name;
                        await MigrationService.getInstance().createAndApplyMigration(
                            bundleName, 'system', `Fix field ${newField.name}`,
                            [{ action: 'ensureField', params: {
                                name: newField.name, bundle: bundleName,
                                fieldType: newField.values.fieldType, label: newField.label,
                                _hid: newField._hid.toString(),
                            }}],
                        );
                    }
                    return newField;
            }
        } catch (e) {
            if (e instanceof ValidationError) {
                consoleLog(`The configuration ${fieldConfiguration.name} is not valid`, e);
            } else {
                throw e;
            }
        }
    }


    /**
     * Get the schema of a field type
     * @param fieldType 
     * @returns 
     */
    private _getSchema(fieldType: string) {
        const type = fieldType.replace("Field__", ""); // remove Field__ to get just the field type. Both Field__type and type are possible as parameter
        const field =  fieldsList.find(fieldClass => fieldClass.fieldType === type);
        if (field) {
            return field.schema.clone();
        } else {
            throw Error(`The field of type ${fieldType} is not available`);
        }
    }

    /**
     * Returns all field schemas
     *
     * @return {*}  {Array<SchemaBase>}
     * @memberof ContentService
     */
    getFieldSchemas(): Array<SchemaBase> {
        return fieldsList.map(field => field.schema);
    }


    /**
     * Returns a field Schema by given type
     *
     * @return {*}  {Array<ContentSchema>}
     * @memberof ContentService
     */
    getFieldSchemaByName(type: string): SchemaBase {
        return this._getSchema(type);
    }

    /**
     * Returns all field schemas
     *
     * @return {*}  {Array<SchemaBase>}
     * @memberof ContentService
     */
        getFieldTypes() {
            return fieldsList;
        }

    /**
     * Creates a new field
     *
     * @param {IFields} fieldConfiguration
     * @return {*}  {Promise<Entity>}
     * @memberof EntityService
     */
    public async createField(fieldConfiguration: IFields, source: string = 'form-designer'): Promise<Field> {
        const existingFieldArrayIndex = this.fields.findIndex(field => field.name === fieldConfiguration.name && field.bundle.toString() === fieldConfiguration.bundle); // name property has to be unique
        if (existingFieldArrayIndex < 0) {
            const newField = getFieldInstance(fieldConfiguration);
            const bundleName = BundleService.getInstance().getBundleById(newField.bundle.toString()).name;

            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Create field ${newField.name}`,
                [{ action: 'ensureField', params: {
                    name: newField.name, bundle: bundleName,
                    fieldType: newField.values.fieldType, label: newField.label,
                    _hid: newField._hid.toString(),
                }}],
            );

            this.fields.push(newField);
            return newField;
        } else {
            throw new Error(`The Field ${fieldConfiguration.name} can not be created. The field already exists.`);
        }
    }


    /**
     * Update a field
     *
     * @param {string} id
     * @param {IFields} fieldConfiguration
     * @return {*}  {Promise<Entity>}
     * @memberof EntityService
     */
    public async updateField(id: string, fieldConfiguration: IFields, source: string = 'form-designer'): Promise<Field> {
        const existingFieldArrayIndex = this.fields.findIndex(field => field._hid.toString() === id);
        if (existingFieldArrayIndex < 0) {
            throw new Error(`The Field ${fieldConfiguration.name} with the id ${id} does not exist.`);
        }

        const oldField = this.fields[existingFieldArrayIndex];
        const bundleName = BundleService.getInstance().getBundleById(oldField.bundle.toString()).name;

        // Lazy import to avoid circular dependency: FieldService ↔ EntityService
        const { default: EntityService } = await import("../entities/EntityService.js");

        // Find entity that uses this field
        const entity = EntityService.getInstance().getEntities().data
            .find(e => Object.values(e.fields || {}).some(ref => ref.toString() === id));

        const operations: IMigrationOperation[] = [];

        // Detect field type change
        if (entity && oldField.values.fieldType !== fieldConfiguration.fieldType) {
            operations.push({ action: 'changeFieldType', params: {
                entity: entity.name, bundle: bundleName,
                name: oldField.name,
                from: oldField.values.fieldType, to: fieldConfiguration.fieldType,
            }});
        }

        if (operations.length > 0 && entity) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Update field ${oldField.name}`,
                operations,
            );
        }

        // In-memory update
        const updatedValues = this.fields[existingFieldArrayIndex].schema.build(fieldConfiguration, this.fields[existingFieldArrayIndex].values) as Field;
        this.fields[existingFieldArrayIndex] = getFieldInstance(updatedValues.values);

        // Persist non-structural changes via migration
        if (operations.length === 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Update field ${oldField.name}`,
                [{ action: 'ensureField', params: {
                    name: this.fields[existingFieldArrayIndex].name,
                    bundle: bundleName,
                    fieldType: this.fields[existingFieldArrayIndex].values.fieldType,
                    label: this.fields[existingFieldArrayIndex].label,
                    _hid: this.fields[existingFieldArrayIndex]._hid.toString(),
                }}],
            );
        }

        return this.fields[existingFieldArrayIndex];
    }


    /**
     * Returns a field with a specific id
     *
     * @return {*}  {Array<Field>}
     * @memberof FieldService
     */
    getFieldById<F extends Field = Field>(id: string): F {
        const field = this.fields.find(fieldItem => fieldItem._hid.toString() === id);
        return field ? field.clone() as F : undefined;
    }

    /**
     * Returns all available fields
     *
     * @return {*}  {Array<Field>}
     * @memberof FieldService
     */
    getFields(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: IFilter; 
    }): IListResponse<Field> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args?.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : queryParams.filter;
            const filterFields = filter?.fields ?? {};
            let query = new Query(filterFields);
            const fieldsRaw = this.fields.map(f => f.getValuesSave()); // raw values so mingo can compare plain strings

            let cursor = query.find<IValues>(fieldsRaw);

            const count = query.find(fieldsRaw).count();

            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);

            const list = cursor.all();

            return {
                data: _.intersectionWith(this.fields, list, (a, b) => a._hid.toString() === b._hid.toString()),
                length: count,
            };
        }

        return {
            data: this.fields,
            length: this.fields.length,
        };
    }

    
}

// Singleton export
export default FieldService;