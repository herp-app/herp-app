import type { IFields } from "./fields/index.js";
import type { IValues } from "./BaseCollection.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import type { IFilter } from "../filters/Filter.js";
import type { IMigrationOperation, IMigrationOperationParams, IFieldMigrationDecision } from "herp-types";
import { FEATURE_KEY, typeOfHidOrType } from "herp-types";
import { getFieldInstance } from "./fields/index.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Field  from "./Field.js";
import fieldsList from "./fields/index.js";
import SchemaBase from "../schemas/SchemaBase.js";
import ValidationError from "../schemas/ValidationError.js";
import _ from 'lodash';
import { consoleError } from "../utils/helper.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { buildFieldMigrationOps } from "../migrations/buildFieldMigrationOps.js";
import { registerFieldService } from "./fieldServiceAccessor.js";
import { rebuildRegistry } from "../configurations/ConfigurationUtils.js";

/**
 * @file The field registry: loads the field configurations (a field that does not validate, and
 * one built from it, is left out and reported in the system log), creates, updates and deletes
 * fields (through migrations) and refreshes the content schemas of the entities using a changed field.
 * It also knows the field documents of a delivery that is being validated (pending fields), so a
 * widget delivered next to its field can be checked against it. A field may name the feature it
 * belongs to in the key `feature`. A load keeps it, and no save of this service sends it to the
 * writer, so a save never changes the key in the yml.
 */

/**
 * The params of the `ensureField` a save sends: the whole field, with its bundle by name. The key
 * `feature` is left out. A save never says which feature a field belongs to, and the writer leaves
 * a key alone that it is not sent. Sent on, a held value would set the key, and null would delete it.
 */
function ensureFieldParamsOf(field: Field, bundleName: string, bundleHid: string): IMigrationOperationParams {
    return { ..._.omit(field.cloneValues(), FEATURE_KEY), bundle: bundleName, bundleHid };
}

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class FieldService {
    private static instance: FieldService;

    private fields: Array<Field> = [];

    /** The field configurations the running init() left out, by hid: their name and why. */
    private _refused = new Map<string, { name: string; reason: string }>();

    public static getInstance(): FieldService {
        if (!FieldService.instance) {
            FieldService.instance = new FieldService();
            registerFieldService(FieldService.instance);
        }

        return FieldService.instance;
    }

    private constructor() {
        
    }

    /**
     * Rebuild the fields from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.fields], () => this.init());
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
        this._refused.clear();
        for (const configuration of configFields) {
            try {
                this._setField(configuration as IFields);
            } catch (e) {
                // Dependency failed to load
                tryAgain.push({configuration, tries: 0});
            }
        }

        const maxTries = 100;
        while (tryAgain.length > 0) {
            tryAgain.forEach((nextTry, index) => {
                // A field built from a refused one — the items of a multiple — waits for something
                // that never loads. It is left out like the refused field, which does not stop the
                // boot either, instead of failing it after the last try as a loading-order problem.
                const refusedDependency = this._refusedDependencyOf(nextTry.configuration);
                if (refusedDependency) {
                    tryAgain.splice(index, 1);
                    this._refuse(nextTry.configuration, `it is built from the field "${refusedDependency.name}", which is not loaded`);
                    return;
                }

                if (nextTry.tries > maxTries) {
                    // reached max tries. Delete form array and log error
                    tryAgain.splice(index, 1);
                    consoleError("Field failed to load", nextTry.lastError, nextTry.configuration, "Maybe caused by missing dependencies");
                    throw nextTry.lastError;
                }

                nextTry.tries++;
                try {
                    this._setField(nextTry.configuration as IFields);
                    // if no error => success => delete from tryAgain array
                    tryAgain.splice(index, 1);
                } catch (e) {
                    nextTry.lastError = e;
                }
            });
        }
    }


    /**
     * Creates or updates a field with given data; depending if the field exists already or not.
     *
     * @param {IFields} configuration
     * @return {*}  {Field}
     * @memberof FieldService
     */
    private _setField(configuration: IFields): Field {
        let saveBack: boolean = false;
        let fieldConfiguration = _.cloneDeep(configuration);

        try {
            const newField = getFieldInstance(fieldConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newField.cloneValues())) {
                fieldConfiguration = newField.values;
                saveBack = true;
            }

            const existingFieldArrayIndex = this.fields.findIndex(field => field.name === fieldConfiguration.name && field.bundle.toString() === fieldConfiguration.bundle);

            if (existingFieldArrayIndex >= 0) {
                const newFieldValues = this.fields[existingFieldArrayIndex].schema.build(fieldConfiguration, this.fields[existingFieldArrayIndex].values);
                this.fields[existingFieldArrayIndex] = getFieldInstance(newFieldValues.values as IFields);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this.fields[existingFieldArrayIndex].values);
                }
                return this.fields[existingFieldArrayIndex];
            } else {
                this.fields.push(newField);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(newField.values);
                }
                return newField;
            }
        } catch (e) {
            if (e instanceof ValidationError) {
                this._refuse(fieldConfiguration, e.message);
            } else {
                throw e;
            }
        }
    }


    /**
     * Leave a field configuration out of the registry. Its entity then has no content schema, which
     * ContentService reports — but the cause is this field, so it goes to the system log under the
     * field's name, not only to the console.
     */
    private _refuse(configuration: IValues, reason: string): void {
        const name = String(configuration.name ?? configuration._hid ?? "");
        if (typeof configuration._hid === "string") {
            this._refused.set(configuration._hid, { name, reason });
        }
        SystemLogMessageService.getInstance().log({
            message: `The field "${name}" is not loaded: ${reason}`,
            variant: "error",
            source: "server",
            category: "administration",
            readableOnUi: false,
        });
    }


    /** The refused field a configuration is built from by hid: the items of a multiple, the fields of a document. */
    private _refusedDependencyOf(configuration: IValues): { name: string; reason: string } | undefined {
        const fields = configuration.fields;
        const candidates = [configuration.items, ...(fields && typeof fields === "object" ? Object.values(fields) : [])];
        for (const candidate of candidates) {
            if (typeof candidate === "string" || candidate instanceof String) {
                const refused = this._refused.get(String(candidate));
                if (refused) {
                    return refused;
                }
            }
        }
        return undefined;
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
            // The static schema itself — its callers only build with it. The
            // former `clone()` deep-copied a SchemaStarter with its whole Joi
            // graph on every reference resolution of a field.
            return field.schema;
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
    public async createField(fieldConfiguration: IFields, source: string = 'system'): Promise<Field> {
        const existingFieldArrayIndex = this.fields.findIndex(field => field.name === fieldConfiguration.name && field.bundle.toString() === fieldConfiguration.bundle); // name property has to be unique
        if (existingFieldArrayIndex < 0) {
            const newField = getFieldInstance(fieldConfiguration);
            const bundleName = BundleService.getInstance().getBundleById(newField.bundle.toString()).name;

            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Create field ${newField.name}`,
                [{ action: 'ensureField', params: ensureFieldParamsOf(newField, bundleName, newField.bundle.toString()) }],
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
    public async updateField(id: string, fieldConfiguration: IFields, source: string = 'system', decisions?: Array<IFieldMigrationDecision>): Promise<Field> {
        const existingFieldArrayIndex = this.fields.findIndex(field => field._hid.toString() === id);
        if (existingFieldArrayIndex < 0) {
            throw new Error(`The Field ${fieldConfiguration.name} with the id ${id} does not exist.`);
        }

        const oldField = this.fields[existingFieldArrayIndex];
        const bundleName = BundleService.getInstance().getBundleById(oldField.bundle.toString()).name;
        const bundleHid = oldField.bundle.toString();

        // Lazy import to avoid circular dependency: FieldService ↔ EntityService
        const { default: EntityService } = await import("../entities/EntityService.js");

        // Find entity that uses this field
        const entity = EntityService.getInstance().getEntities().data
            .find(e => Object.values(e.fields || {}).some(ref => ref.toString() === id));

        // In-memory update first, so the full-config ensureField below reflects the new values.
        const updatedValues = this.fields[existingFieldArrayIndex].schema.build(fieldConfiguration, this.fields[existingFieldArrayIndex].values) as Field;
        this.fields[existingFieldArrayIndex] = getFieldInstance(updatedValues.values);
        const updatedField = this.fields[existingFieldArrayIndex];

        const ensureFullConfig: IMigrationOperation = {
            action: 'ensureField',
            params: ensureFieldParamsOf(updatedField, bundleName, bundleHid),
        };

        const operations: IMigrationOperation[] = [];
        // What the author decided about existing data — kept apart from the configuration below and
        // written as its own migration. An app delivers its configuration as plain ymls and ships
        // migrations only for what those cannot express, so this is the file an author takes over
        // into the app; mixed with an ensureField that merely repeats the yml, it would not be
        // usable as it stands.
        const dataOperations: IMigrationOperation[] = [];
        const fieldDecisions = (decisions ?? []).filter(d => d.kind === 'rename' || d.kind === 'changeType' || d.kind === 'setDefault');

        if (fieldDecisions.length > 0) {
            // Author-supplied data strategies: map each decision to its migration op(s). The decision
            // carries from/to/fromType/toType explicitly, so we trust it instead of re-diffing.
            for (const decision of fieldDecisions) {
                dataOperations.push(...buildFieldMigrationOps(
                    { ...decision, entity: decision.entity || String(entity?.name ?? '') },
                    { bundleName, bundleHid, entityHid: entity?._hid?.toString() },
                ));
            }
            // Persist the full field config too — except when a type change owns the field hid
            // (changeFieldType regenerates it; an ensureField keyed by the old hid would conflict).
            if (!fieldDecisions.some(d => d.kind === 'changeType')) {
                operations.push(ensureFullConfig);
            }
        } else if (entity && oldField.values.fieldType !== fieldConfiguration.fieldType) {
            // Legacy path (no authored decision): a structural type change with no data strategy.
            operations.push({ action: 'changeFieldType', params: {
                entity: entity.name, bundle: bundleName, entityHid: entity._hid.toString(),
                name: oldField.name,
                from: oldField.values.fieldType, to: fieldConfiguration.fieldType,
            }});
        } else {
            operations.push(ensureFullConfig);
        }

        // Configuration first: a data operation reads the field through the configuration it is
        // about, so it has to be current before the data is touched.
        if (operations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Update field ${oldField.name}`,
                operations,
            );
        }

        if (dataOperations.length > 0) {
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName, source, `Migrate data of field ${oldField.name}`,
                dataOperations,
            );
        }

        // Refresh the ContentSchema + mongoose model of EVERY entity using the field, so the updated
        // Field instance is what the next save sees (stale resolved references / storage type after
        // the update) — a shared field (e.g. averpId) sits on many entities, and an `index` flag
        // set on it has to reach each of their collections, not only the first one's.
        const users = EntityService.getInstance().getEntities().data
            .filter(e => Object.values(e.fields || {}).some(ref => ref.toString() === id));
        if (users.length > 0) {
            const { default: ContentService } = await import("../content/ContentService.js");
            for (const user of users) {
                const userBundle = BundleService.getInstance().getBundleById(user.bundle.toString()).name;
                await ContentService.getInstance().refreshSchema(userBundle, user.name);
            }
        }

        return updatedField;
    }


    /**
     * Field documents a delivery brings along that are not registered yet. An app delivers a field
     * and the widget for it together, and the widget is checked before either is written.
     */
    private _pendingFields = new Map<string, IValues>();

    /**
     * Runs `fn` with the given field documents known as pending: `multipleItemsTypeOf` answers for
     * them as it does for a registered field. Nothing is registered, and what was pending before
     * is put back afterwards.
     */
    public async withPendingFields<T>(documents: ReadonlyArray<IValues>, fn: () => Promise<T>): Promise<T> {
        const before = this._pendingFields;
        this._pendingFields = new Map(before);
        for (const document of documents) {
            if (document?._hid) {
                this._pendingFields.set(String(document._hid), document);
            }
        }
        try {
            return await fn();
        } finally {
            this._pendingFields = before;
        }
    }

    /**
     * The field type of the items of a multiple field, as its hid type (`Field__enumeration`), of a
     * registered field or of a pending one. Undefined when the field is not known or has no items.
     */
    public multipleItemsTypeOf(hid: string): string | undefined {
        const registered = this.fields.find((field) => field._hid.toString() === hid);
        const items: unknown = registered ? (registered.values as IValues).items : this._pendingFields.get(hid)?.items;
        if (items === undefined || items === null) {
            return undefined;
        }
        // The items are a field hid, or an inline field definition that carries its hid.
        const itemsHid = typeof items === "object" ? (items as IValues)._hid : items;
        return itemsHid ? typeOfHidOrType(String(itemsHid)) : undefined;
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

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : queryParams.filter;
            const filterFields = filter?.fields ?? {};
            let query = new Query(filterFields);
            const fieldsRaw = this.fields.map(f => f.cloneValues()); // raw values so mingo can compare plain strings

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