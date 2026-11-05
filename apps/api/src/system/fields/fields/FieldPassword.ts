import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldPassword as IFieldPasswordBase, Hid } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import Bcrypt from 'bcryptjs';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The password field type. It hashes the value when it is validated.
 */


export interface IFieldPassword extends OverrideKeys<IFieldPasswordBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}


/**
 * A field handling password values. Which hashes the value on validation
 *
 * @export
 * @class FieldPassword
 * @extends {Field}
 */
export default class FieldPassword extends Field {
    public readonly storageType = StorageTypes.String;

    static fieldType: IFieldPassword["fieldType"] = 'password';
    static fieldInformation = { label: "Password", description: "A hashed password field" };

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__password").toString()),
            fieldType: Joi.string().valid('password').required(),
        })
        .id('FieldPassword');

    static schema = new SchemaStarter(fieldTypeOf(FieldPassword.fieldType), FieldPassword.schemaRaw);

    /**
     * Creates an instance of FieldPassword.
     * @param {IFieldPassword)} field configuration of the fields behavior
     * @memberof FieldPassword
     */
    constructor(field: IFieldPassword) {
        super(field, FieldPassword.schema);
    }

    /**
     * Validates and returns the hashed value. If not valid it throws an error and insures protection of the field.
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldPassword
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;
        
        // validationMode is reading so return nothing
        if (validationMode === ValidationMode.read || validationMode === ValidationMode.saveRead) {
            return undefined;
        }

        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is  protected
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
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
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data
        let joi = Joi.string();

        // this field is required
        if (
            (validationMode !== ValidationMode.update && validationMode !== ValidationMode.saveLoad)
            && this.optional !== true
        ) {
            joi = joi.required();
        }

        // validation
        let validationResult = joi.validate(value);
        if (validationResult.error) {
            throw new ValidationError({
                path: this._path, 
                message: validationResult.error.details[0].message
            });
        }

        if (validationResult.value === undefined) {
            return undefined;
        }

        // Already hashed (bcrypt: $2a$, $2b$ — modern bcryptjs default, $2y$ — php variant)
        if (/^\$2[aby]\$/.test(validationResult.value)) {
            return validationResult.value;
        }
        // plain text so hash value
        return Bcrypt.hashSync(validationResult.value, Bcrypt.genSaltSync(8));
    }

    public getDefinition(): IFieldPassword {
        return {
            ...super.getDefinition(),
            fieldType: FieldPassword.fieldType,
        } as IFieldPassword;
    }
}
