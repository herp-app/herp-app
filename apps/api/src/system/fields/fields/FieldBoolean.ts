import type { IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldBoolean as IFieldBooleanBase, IFieldBooleanOptions, Hid } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

/**
 * @file The boolean field type. Its value is true or false.
 */


export interface IFieldBoolean extends OverrideKeys<MakeHidOptional<IFieldBooleanBase>, {
    fieldType: "boolean";
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}


/**
 * A field handling boolean values
 *
 * @export
 * @class FieldBoolean
 * @extends {Field}
 */
export default class FieldBoolean extends Field {

    static fieldType: IFieldBoolean["fieldType"] = "boolean";
    static fieldInformation = { label: "Boolean", description: "A true/false toggle field" };

    public readonly storageType = StorageTypes.Boolean;
    declare public readonly defaultValue: boolean;


    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__boolean").toString()),
        fieldType: Joi.string().valid('boolean').required().label("Field Type"),
        defaultValue: Joi.boolean().optional().label("Default Value"),
    }).id('FieldBoolean');

    static schema = new SchemaStarter(fieldTypeOf(FieldBoolean.fieldType), FieldBoolean.schemaRaw);


    /**
     * Creates an instance of FieldBoolean.
     * @param {IFieldBoolean} field configuration of the fields behavior
     * @memberof FieldBoolean
     */
    constructor(field: IFieldBoolean) {
        super(
            field, 
            FieldBoolean.schema,
        );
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
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?:unknown): unknown {
        const { validationMode } = validationOptions;
        
        // its a non changing update - no value should be updated
        if (
            validationMode === ValidationMode.update  
            && value === undefined 
            && valueBeforeUpdate !== undefined
        ) {
            return valueBeforeUpdate;
        }

        // no value is given on create
        if (
            validationMode !== ValidationMode.update  
            && this.defaultValue !== undefined  
            && value === undefined  
            && valueBeforeUpdate === undefined
        ) {
                return this.defaultValue;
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

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.boolean();

        // this field is required
        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && this.optional !== true
        ) {
            joi = joi.required();
        }

        // validation
        let output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path, 
                message: output.error.details[0].message,
                value,
            });
        }
        output = output.value;

        return output;
    }


    public getDefinition(): IFieldBoolean {
        return {
            ...super.getDefinition(),
            fieldType: FieldBoolean.fieldType,
            defaultValue: this.defaultValue,
        };
    }

}