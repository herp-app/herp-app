import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type { FieldPath, IFieldWithSubFields, ISchema, ISchemaValidationOptions } from "./ISchema.js";
import { isOfType } from "../utils/helper.js";
import BaseCollection from "../fields/BaseCollection.js";
import Field from "../fields/Field.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import SchemaBase from "./SchemaBase.js";
import _ from 'lodash';
import Schema from "./Schema.js";

/**
 * Runs through each field inside a schema and puts the field as argument in a given function. Deep means through the complete hierarchical field tree.
 *
 * @export
 */
export function eachFieldDeep (schema: SchemaBase, adjuster: (path: FieldPath, fieldName: string, field: IField, schemaPath: FieldPath ) => void) {

    const schemaDefinition = schema.getDefinition();

        const runner = (schemaInRun: ISchema, chain: FieldPath, schemaChain: FieldPath, addField: boolean = true) => {
            for (const [fieldName, field] of Object.entries(schemaInRun)) {
                if (addField) {
                    adjuster([...chain, fieldName], fieldName, field, [...schemaChain, fieldName]);
                }
                
                if (field.hasOwnProperty("fields")) {
                    runner(field.fields as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "fields"] : [...schemaChain, "fields"]);
                }

                if (field.hasOwnProperty("items")) {
                        runner({items: field.items} as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "items"] : schemaChain, false);
                }
            }
        };
    
        runner(schemaDefinition, [], []);
}

export function eachFieldValueDeep (baseCollection: BaseCollection, adjuster: (path: FieldPath, fieldName: string, field: IField, value: unknown) => void) {

    const runner = (values: IValues | Array<IValues>, schema: SchemaBase, chain: FieldPath) => {
        for (const[fieldName, value] of Object.entries(values)) {
            const subDocument = schema.name === "Field__multiple__items" ? schema.fields.items : schema.fields[fieldName];
            if (Array.isArray(value) && subDocument && isOfType<IFieldWithSubFields>(subDocument, "getSubSchema")) {
                // handle arrays
                value.forEach((singleValue, index) => {
                    const subDocumentValue = subDocument.getSubSchema().fields.items;

                    if (Array.isArray(singleValue)  && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                        // Subfield is also a multiple field

                        runner(singleValue, subDocumentValue.getSubSchema(), [...chain, fieldName, index.toString()]);

                    } else if (typeof singleValue === "object" && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                        // handle subDocuments
                        runner(singleValue as IValues, subDocumentValue.getSubSchema(), [...chain, fieldName, index.toString()]);
                        
                    } else {
                        // all normal fields
                        adjuster([...chain, fieldName, index.toString()], fieldName, subDocument.getSubSchema().fields.items.getDefinition(), singleValue);
                    }
                });
                
            } else if (typeof value === "object" && subDocument && isOfType<IFieldWithSubFields>(subDocument, "getSubSchema")) {
                // handle key value objects
                if (subDocument.getDefinition().fieldType === "keyValue") {
                    const subDocumentValue = subDocument.getSubSchema().fields.items;

                    for (const [key, singleValue] of Object.entries(value)) {
                        if (typeof singleValue === "object" && isOfType<IFieldWithSubFields>(subDocumentValue, "getSubSchema")) {
                            // handle subDocuments
                            runner(singleValue as IValues, subDocumentValue.getSubSchema(), [...chain, fieldName, key]);
                            
                        } else {
                            // all normal fields
                            adjuster([...chain, fieldName, key], fieldName, subDocument.getSubSchema().fields.items.getDefinition(), singleValue);
                        }
                    }
                }  else {
                    // handle subDocuments
                    runner(value as IValues, subDocument.getSubSchema(), [...chain, fieldName]);
                }
            } else {
                // handle normal fields
                const definition: IField = schema.fields[fieldName] ? schema.fields[fieldName].getDefinition() : subDocument ? subDocument.getDefinition() : undefined;
                adjuster([...chain, fieldName], fieldName, definition, value);
            }
        }
    };

    runner(baseCollection.values, baseCollection.schema, []);
}

/**
 * Makes all fields of a schema optional so that partial information can be built.
 *
 * @export
 */
export function partialSchema<S extends Schema>(schema: S): S {
    let iSchema: ISchema = {};

    eachFieldDeep(schema, (path, fieldName, field, schemaPath) => {
        let newField = {
            ...field,
            optional: true,
        };

        if (newField.fieldType === "multiple") {
            newField.options = {
                ...field.options,
                min: 0,
                max: undefined,
            };
        }

        _.set(iSchema, schemaPath, newField);
    });

    return schema.clone().load(iSchema);
}

/**
 * Populates a specific path
 *
 * @export
 * @param {{populate: string[], data: BaseCollection, validationOptions?: ISchemaValidationOptions}} props
 * @return {*}  {Promise<IValues>}
 */
export async function populateByPath (props: {populate: string[], data: BaseCollection, validationOptions?: ISchemaValidationOptions}): Promise<IValues> {
    const {populate, data, validationOptions} = props;
    let output: IValues = data.getValuesSave();

    let populationJobs: Array<Promise<void>> = [];
    eachFieldValueDeep(data, async (path) => {
        for (const pathToPopulate of populate) {
                if (pathToPopulate === path.filter(item => isNaN(Number(item))).join(".")) {
                    if (_.has(data.values, path)) {
                        const referenceValue = _.get(data.values, path);

                        if (referenceValue instanceof ReferenceValue) {
                            populationJobs.push(
                                new Promise((resolve) => {
                                    // No schema already in cache so load this schema
                                        referenceValue.getPopulatedData().then(async (populatedData) => {
                                            // Populate data when path is availalble
                                            let output2 = populatedData.getValuesSave();

                                                // extract all paths that contains this path. This paths are siblings of the current path and need to run a separate population
                                            const subPopulationPath = populate.filter(pathItem => pathItem.startsWith(pathToPopulate) && pathItem !== pathToPopulate);
                                            if (subPopulationPath.length >= 1) {
                                                output2 = await populateByPath({populate: subPopulationPath.map(item => item.replace(pathToPopulate + ".", "")), data: populatedData, validationOptions});
                                            }

                                            output = _.set(output, path, output2);
                                            resolve();
                                        });
                                        
                                    
                                })
                            );
                        }
                    }

                }
        }
    });
    await Promise.all(populationJobs);
    return output;
}


/**
 * populates all references of content by hierarchical level.
 *
 * @export
 * @param {{populate: string[], data: BaseCollection}} props
 */
 export async function populateByLevel(props: {maxLevel?: number, data: BaseCollection, exclude?: Array<FieldPath>, noFieldWidgets?: boolean, validationOptions?:  ISchemaValidationOptions}): Promise<IValues> {
    const {maxLevel, data, exclude, noFieldWidgets, validationOptions} = props;

    let output: IValues = data.getValuesSave();
    const exclusions = exclude ? exclude.map(paths => paths.join(".")) : [];

    const runObject = async (value: unknown, path: FieldPath = [], level: number = 0) => {
        // excluded pathes
        if (exclusions.indexOf(path.join(".")) !== -1) {
            _.set(output, path, value);
            return;
        }

        if (value && value instanceof ReferenceValue) {
            let populatedData = await value.getPopulatedData();
            _.set(output, path, populatedData.getValuesSave());

            if ((maxLevel && level + 1 < maxLevel) || !maxLevel) {
                await runObject(populatedData.values, path, level + 1);
            }
            return;
        }

        if (value && Array.isArray(value)) {
            let index = 0;
            for (const item of value) {
                    await runObject(item, [...path, index.toString()], level);
                index++;
            }
            return;
        }

        if (value && typeof value === "object") {
            for (const [key, val] of Object.entries(value)) {
                await runObject(val, [...path, key], level);
            }

            // Resolve field default widgets for fields manually here. This is because fields has schema starter and have no ReferenceValue to the widget entity.
            // This manual step here is only needed for fields referencing to other entities which has a schema depending on fields itself.
            // this manual step breaks the redundancy the populateByLevel would run into when using real ReferenceValue data type.
            if (!noFieldWidgets) {
                if (isOfType<IField>(value, "defaultInputWidget") && value.defaultInputWidget) {
                    try {
                        const widget = await new ReferenceValue<"FieldWidget">(value.defaultInputWidget).getPopulatedData();
                        const widgetValues = widget.getValuesSave();
                        const forFieldsOf = (await widget.widgetType.getPopulatedData()).forFieldsOf;
                        if (!widgetValues .forField && value._hid.toString().startsWith(forFieldsOf) || widgetValues .forField === value._hid.toString()) {
                            _.set(output, [...path, "defaultInputWidget"], widgetValues);
                        }
                    } catch (e) {
                        console.warn(`[populateByLevel] Failed to resolve defaultInputWidget "${value.defaultInputWidget}" for field "${value.name ?? value._hid}": ${e instanceof Error ? e.message : e}`);
                    }
                }
                if (isOfType<IField>(value, "defaultDisplayWidget") && value.defaultDisplayWidget) {
                    try {
                        const widget = await new ReferenceValue<"FieldWidget">(value.defaultDisplayWidget).getPopulatedData();
                        const widgetValues = widget.getValuesSave();
                        const forFieldsOf = (await widget.widgetType.getPopulatedData()).forFieldsOf;
                        if (!widgetValues .forField && value._hid.toString().startsWith(forFieldsOf) || widgetValues .forField === value._hid.toString()) {
                            _.set(output, [...path, "defaultDisplayWidget"], widgetValues);
                        }
                    } catch (e) {
                        console.warn(`[populateByLevel] Failed to resolve defaultDisplayWidget "${value.defaultDisplayWidget}" for field "${value.name ?? value._hid}": ${e instanceof Error ? e.message : e}`);
                    }
                }
            }
        }

                        

    };
    await runObject(data.values);

    return output;
}


/**
 * Populates defaultInputWidget and defaultDisplayWidget references in a plain ISchema definition.
 * Use this when returning schema definitions from resolvers that don't go through populateByLevel.
 */
export async function populateSchemaWidgets(schema: ISchema): Promise<ISchema> {
    const populateField = async (field: IField) => {
        if (field.defaultInputWidget && typeof field.defaultInputWidget === "string") {
            try {
                const widget = await new ReferenceValue<"FieldWidget">(field.defaultInputWidget).getPopulatedData();
                (field as any).defaultInputWidget = widget.getValuesSave();
            } catch (e) {
                console.warn(`[populateSchemaWidgets] Failed to resolve defaultInputWidget "${field.defaultInputWidget}" for field "${field.name ?? field._hid}": ${e instanceof Error ? e.message : e}`);
            }
        }
        if (field.defaultDisplayWidget && typeof field.defaultDisplayWidget === "string") {
            try {
                const widget = await new ReferenceValue<"FieldWidget">(field.defaultDisplayWidget).getPopulatedData();
                (field as any).defaultDisplayWidget = widget.getValuesSave();
            } catch (e) {
                console.warn(`[populateSchemaWidgets] Failed to resolve defaultDisplayWidget "${field.defaultDisplayWidget}" for field "${field.name ?? field._hid}": ${e instanceof Error ? e.message : e}`);
            }
        }
    };

    const runner = async (schemaLevel: ISchema) => {
        for (const field of Object.values(schemaLevel)) {
            if (!field || typeof field !== 'object') continue;
            await populateField(field);

            if (field.hasOwnProperty("fields") && field.fields && typeof field.fields === 'object') {
                await runner(field.fields as ISchema);
            }
            if (field.hasOwnProperty("items") && field.items && typeof field.items === 'object') {
                await runner({ items: field.items } as ISchema);
            }
        }
    };

    await runner(schema);
    return schema;
}


/**
 * extracts a field definition
 * @param schema A schema where a field should be extracted
 * @param path Array of path elements of the position of the field in the given schema
 * @returns Instance of the requested field or undefined if the path is not available
 */
export function getFieldByPath(schema: SchemaBase, path: FieldPath): Field | undefined {

    const runner = (levelPath: FieldPath, definition: SchemaBase): Field => {
        const field = definition.fields[levelPath[0]];

        if (field && isOfType<IFieldWithSubFields>(field, "getSubSchema") && levelPath.length > 1) {
            return runner(levelPath.slice(1, levelPath.length), field.getSubSchema());
        }

        if (field) {
            return field;
        }
    };

    return runner(path, schema);
}