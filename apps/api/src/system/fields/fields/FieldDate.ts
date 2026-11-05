import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldDate as IFieldDateBase, Hid } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The date field type. Its value is a date and a time.
 */


export interface IFieldDate extends OverrideKeys<MakeHidOptional<IFieldDateBase>, {
    bundle: string | Hid<"Bundle">;
    defaultValue: Date | string;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/**
 * A field handling string values
 *
 * @export
 * @class FieldDate
 * @extends {Field}
 */
export default class FieldDate extends Field {
    static fieldType: IFieldDate["fieldType"] = 'date';
    static fieldInformation = { label: "Date", description: "A date and time field" };

    public readonly storageType = StorageTypes.Date;
    declare public readonly defaultValue: IFieldDate["defaultValue"];


    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__date").toString()),
            fieldType: Joi.string().valid('date').required(),
            defaultValue: Joi.date().optional(),
        })
        .id('FieldDate');

    static schema = new SchemaStarter(fieldTypeOf(FieldDate.fieldType), FieldDate.schemaRaw);

    /**
     * Creates an instance of FieldDate.
     * @param {IFieldDate)} field configuration of the fields behavior
     * @memberof FieldDate
     */
    constructor(field: IFieldDate) {
        super(field, FieldDate.schema);
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldDate
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is  protected
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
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
            validationMode !== ValidationMode.update &&
            this.defaultValue !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            return this.defaultValue;
        }

        // this field should be reset
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.date().iso();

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
            });
        }

        if (output?.value === undefined) {
            return undefined;
        }

        return new Date(output.value);
    }

    public getDefinition(): IFieldDate {
        return {
            ...super.getDefinition(),
            fieldType: FieldDate.fieldType,
            defaultValue: this.defaultValue,
        };
    }
}
