import type { IValues } from "../BaseCollection.js";
import type { IField } from "../Field.js";
import type { FieldPosition, IValidationOptions } from "../../schemas/ISchema.js";
import Joi from "joi";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import FieldIndex from "./index.js";
import _ from 'lodash';
import ValidationError, { ValidationErrorType } from "../../schemas/ValidationError.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { fieldTypeOf } from "herp-types";

/**
 * @file The schema field type. Its value is a schema configuration: a config-only map of field
 * definitions, each checked against its field type's definition schema.
 */

export interface IFieldSchema extends IField {
    defaultValue?: IValues;
}

/**
 * A field handling schema configurations
 *
 * @export
 * @class FieldSchema
 * @extends {Field}
 */
export default class FieldSchema extends Field {

    static fieldType = "schema";
    static fieldInformation = { label: "Schema", description: "A schema reference" };

    public readonly storageType = StorageTypes.Object;

    static schemaRaw = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__schema").toString()),
        fieldType: Joi.string().valid('schema').required(),
        defaultValue: Joi.object().required().keys().pattern(/./, 
            Joi.any(),
        ).min(1).optional(),
    }).id('FieldSchema');

    static schema = new SchemaStarter(fieldTypeOf(FieldSchema.fieldType), FieldSchema.schemaRaw);


    private _protectedPaths: Array<string> = [];

    declare public defaultValue: IValues;


    /**
     * Creates an instance of FieldSchema.
     * @param {IFieldSchema} field configuration of the fields behavior
     * @memberof FieldSchema
     */
    constructor(field: IFieldSchema) {
        super(
            field, 
            FieldSchema.schema,
        );
    }

    /**
     * protects a value of this field
     *
     * @param {FieldPosition} [fieldPath]
     * @memberof FieldSchema
     */
    public protect(fieldPath?: FieldPosition): this {
        if (!fieldPath) {
            this._protected = true;
        } else {
            this._protectedPaths.push(fieldPath);
        }
        return this;
    }

    
    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof Field
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // its a non changing update - no value should be updated
        if (
            validationMode === ValidationMode.update  
            && value === undefined 
            && valueBeforeUpdate !== undefined
        ) {
            return valueBeforeUpdate;
        }

        // this field is  protected
        if (
            validationMode === ValidationMode.update 
            && this._protected 
            && valueBeforeUpdate !== undefined
        ) {
            return valueBeforeUpdate;
        }

        // this field is forbidden but on update return the value before
        if (
            this._forbidden 
            && validationMode === ValidationMode.update 
            && valueBeforeUpdate !== undefined ) {
            return valueBeforeUpdate;
        }

        // this field is forbidden
        if (this._forbidden) {
            return undefined;
        }

        // this field should be reset
        if (
            validationMode === ValidationMode.update 
            && value === null
        ) {
            return undefined;
        }

        // return default value if no value is given
        if (
            validationMode !== ValidationMode.update  
            && this.defaultValue !== undefined  
            && value === undefined 
            && valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.object().keys().pattern(/./, 
            Joi.any(),
            // Joi.alternatives(FieldIndex.map(classes => classes.schema))
        );

        // this field is required
        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required().min(1);
        }

        // validation
        const joiValidation  = joi.validate(value);
        if ( joiValidation.error) {
            throw new ValidationError({
                path: this._path, 
                message:  joiValidation.error.details[0].message,
            });
        }

        let output: {[key: string]: IField}  =  joiValidation.value;

        // validate each subfield
        if (validationMode !== ValidationMode.update && output) {
            for (const [fieldName, fieldConfiguration] of Object.entries(output)) {
                if (!fieldConfiguration || typeof fieldConfiguration !== "object" || Array.isArray(fieldConfiguration)) {
                    throw new ValidationError({
                        path: [...this._path, fieldName],
                        message: "is not a field definition.",
                        schemaName: this.name,
                    });
                }
                const fieldSchema = FieldIndex.find(field => field.fieldType === fieldConfiguration.fieldType);
                if (fieldSchema) {
                    const joiFieldValidation = fieldSchema.schemaRaw.validate(fieldConfiguration);
                    if (joiFieldValidation.error) {
                        const errorDetails = joiFieldValidation.error.details[0];
                        // A custom rule carries its text in the context; Joi's own errors (a
                        // required setting) only in the detail itself.
                        const contextMessage: unknown = errorDetails.context?.message;
                        throw new ValidationError({
                            path: [...this._path, fieldName, ...errorDetails.path.map(item => item.toString())],
                            message: typeof contextMessage === "string" ? contextMessage : errorDetails.message,
                            type: ValidationErrorType.required,
                            schemaName: this.name,
                        });
                    }
                    output[fieldName] = joiFieldValidation.value;
                } else {
                    throw new ValidationError({
                        path: [...this._path, fieldName], 
                        message: "has a wrong type.",
                    });
                }
            }
        }

        let protectedValues: IValues = {};
        for (const protectionPath of this._protectedPaths) {
            const protectedValue = _.get(valueBeforeUpdate, protectionPath);
            if (protectedValue) {
                protectedValues = _.set(protectedValues as IValues, protectionPath, protectedValue);
            }
        }

        // Merge INTO A FRESH object: `valueBeforeUpdate` is the caller's loaded
        // record and must not be mutated. The merge-with-before semantics stay —
        // config schemas are written whole through MigrationService, deletion
        // happens by rewriting the yml, never through this update path.
        output = _.merge({}, valueBeforeUpdate, output, protectedValues);

        if (Object.keys(output).length === 0) {
            return undefined;
        }

        return output;
    }


    public getDefinition(): IFieldSchema {
        return {
            ...super.getDefinition(),
            fieldType: FieldSchema.fieldType,
            defaultValue: this.defaultValue,
        };
    }

}