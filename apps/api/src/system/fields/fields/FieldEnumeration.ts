import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldEnumeration as IFieldEnumerationBase } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import ReferenceValue from './ReferenceValue.js';

export interface IFieldEnumeration extends OverrideKeys<MakeHidOptional<IFieldEnumerationBase>, {
    bundle: string | ReferenceValue<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/**
 * A field handling predefined enumerations values. It is like/for the selection box in the browser.
 *
 * @export
 * @class FieldEnumeration
 * @extends {Field}
 */
export default class FieldEnumeration extends Field {
    public readonly storageType = StorageTypes.String;

    static fieldType: IFieldEnumeration["fieldType"] = 'enumeration';
    static fieldInformation = { label: "Enumeration", description: "A selection from predefined key-value pairs" };

    declare public readonly defaultValue: string;
    public readonly items: { [key: string]: string };

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__enumeration").toString()),
            fieldType: Joi.string().valid('enumeration').required().label("Field Type"),
            defaultValue: Joi.string().optional().label("Default Value"),
            items: Joi.object().pattern(Joi.string(), [Joi.string()]).label("Items").meta({fieldType: "keyValue"}),
        })
        .id('FieldEnumeration');

    static schema = new SchemaStarter("Field__" + FieldEnumeration.fieldType, FieldEnumeration.schemaRaw);

    /**
     * Creates an instance of FieldEnumeration.
     * @param {IFieldEnumeration)} field configuration of the fields behavior
     * @memberof FieldEnumeration
     */
    constructor(field: IFieldEnumeration) {
        super(field, FieldEnumeration.schema);
        this.items = field.items;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldEnumeration
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            if (this.optional) {
                return undefined;
            } else {
                return valueBeforeUpdate;
            }
        }

        // this field is protected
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
        const validEnums = Object.keys(this.items);
        let joi = Joi.string().valid(...validEnums);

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
        } else {
            joi = joi.optional().allow(null);
        }

        // validation
        let output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path,
                message: output.error.details[0].message,
            });
        }
        output = output.value;

        return output;
    }

    public getDefinition(): IFieldEnumeration {
        return {
            ...super.getDefinition(),
            fieldType: FieldEnumeration.fieldType,
            defaultValue: this.defaultValue,
            items: this.items,
        };
    }
}
