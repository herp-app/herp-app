import type  { IField } from '../Field.js';
import type { IValidationOptions } from '../../schemas/ISchema.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import { fieldTypeOf } from 'herp-types';

/**
 * @file The unknown field type. It is a placeholder and the fallback when no other field type fits.
 */

export interface IFieldUnknown extends IField {}

/**
 * A field which is a placeholder.
 * It is commonly used on fields that are available until runtime.
 *
 * @export
 * @class FieldUnknown
 * @extends {Field}
 */
export default class FieldUnknown extends Field {
    static fieldType = 'unknown';
    static fieldInformation = { label: "Unknown", description: "A fallback field type" };

    public readonly storageType = StorageTypes.Boolean;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__unknown").toString()),
            fieldType: Joi.string().valid('unknown').required(),
        })
        .id('FieldUnknown');

    static schema = new SchemaStarter(fieldTypeOf(FieldUnknown.fieldType), FieldUnknown.schemaRaw);


    constructor(field: IFieldUnknown) {
        super(
            field, 
            FieldUnknown.schema,
        );
    }

    /**
     * Because this field is just a placeholder, no validation will be run.
     *
     * @param {ValidationMode} validationMode
     * @param {unknown} [value]
     * @param {unknown} [valueBeforeUpdate]
     * @return {*}  {unknown}
     * @memberof FieldUnknown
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

        // no value is given
        if (
            validationMode !== ValidationMode.update
            && this.defaultValue !== undefined  
            && value === undefined 
            && valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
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
        let joi = Joi.any();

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

    public getDefinition(): IFieldUnknown {
        return {
            ...super.getDefinition(),
            fieldType: FieldUnknown.fieldType,
        };
    }
}
