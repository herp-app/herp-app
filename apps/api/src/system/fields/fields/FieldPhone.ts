import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldPhone as IFieldPhoneBase, Hid } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import type { CountryCode } from 'libphonenumber-js/min';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file The phone field type. It stores a phone number in international form, such as `+491701234567`.
 */

export interface IFieldPhone extends OverrideKeys<MakeHidOptional<IFieldPhoneBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/**
 * A phone number normalized to E.164 ("+491701234567") on AUTHORING: every
 * input variant of the same number becomes the same stored value, so search,
 * `$eq` filters and duplicate detection work. Reads pass stored values
 * through untouched — legacy un-normalized data stays readable and gets
 * normalized on its next edit.
 */
export default class FieldPhone extends Field {
    static fieldType: IFieldPhone["fieldType"] = 'phone';
    static fieldInformation = { label: "Phone", description: "A phone number, normalized to international form" };

    public readonly storageType = StorageTypes.String;
    declare public readonly defaultValue: string;
    declare public readonly options: IFieldPhone["options"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__phone").toString()),
            fieldType: Joi.string().valid('phone').required().label("Field Type"),
            defaultValue: Joi.string().optional().label("Default Value"),
            options: Field.schemaOptions.keys({
                defaultRegion: Joi.string().length(2).uppercase().optional().label("Default Region")
                    .description("ISO 3166 country used to interpret national input (0170…); without it only +international input is accepted"),
            }),
        })
        .id('FieldPhone');

    static schema = new SchemaStarter(fieldTypeOf(FieldPhone.fieldType), FieldPhone.schemaRaw);

    constructor(field: IFieldPhone) {
        super(field, FieldPhone.schema);
    }

    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && value === undefined && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is protected
        if (validationMode === ValidationMode.update && this._protected && valueBeforeUpdate !== undefined) {
            return valueBeforeUpdate;
        }

        // this field is forbidden but on update return the value before
        if (this._forbidden && validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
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
        if (validationMode === ValidationMode.update && value === null) {
            return undefined;
        }

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        let joi = Joi.string();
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
            joi = joi.optional().allow('').allow(null);
        }

        const output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path,
                message: output.error.details[0].message,
            });
        }
        if (output.value === undefined || output.value === null || output.value === "") {
            return output.value;
        }

        // Only AUTHORING normalizes/enforces — stored values must stay
        // readable even when they predate the phone type.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        if (!isAuthoring) {
            return output.value;
        }

        const region = (this.options as { defaultRegion?: string } | undefined)?.defaultRegion as CountryCode | undefined;
        const parsed = parsePhoneNumberFromString(String(output.value), region);
        if (!parsed || !parsed.isValid()) {
            throw new ValidationError({
                path: this._path,
                message: `"${String(output.value)}" is not a valid phone number${region ? "" : " (use international form, e.g. +49…)"}.`,
            });
        }

        return parsed.number;
    }

    public getDefinition(): IFieldPhone {
        return {
            ...super.getDefinition(),
            fieldType: FieldPhone.fieldType,
            defaultValue: this.defaultValue,
            options: this.options,
        };
    }
}
