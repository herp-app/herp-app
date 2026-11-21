import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldPercentage as IFieldPercentageBase, Hid } from 'herp-types';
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
 * @file The percentage field type. It stores the fraction, so 19% is stored as 0.19.
 */

export interface IFieldPercentage extends OverrideKeys<MakeHidOptional<IFieldPercentageBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}

/**
 * A percentage stored as its FRACTION (0.19 for 19%). Consumers compute with
 * the value directly; ONLY widgets convert ×100 for input and display — one
 * convention, no factor-100 ambiguity.
 */
export default class FieldPercentage extends Field {
    static fieldType: IFieldPercentage["fieldType"] = 'percentage';
    static fieldInformation = { label: "Percentage", description: "A percentage, stored as its fraction (0.19 = 19%)" };

    public readonly storageType = StorageTypes.Number;
    declare public readonly defaultValue: number;
    declare public readonly options: IFieldPercentage["options"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__percentage").toString()),
            fieldType: Joi.string().valid('percentage').required().label("Field Type"),
            defaultValue: Joi.number().optional().label("Default Value"),
            options: Field.schemaOptions.keys({
                min: Joi.number().optional().label("Minimum").description("Fraction form, 0.1 = 10%"),
                max: Joi.number().optional().label("Maximum").description("Fraction form, 1 = 100%"),
                precision: Joi.number().integer().min(0).optional().label("Precision")
                    .description("Decimal places of the fraction (4 = 12.34%)"),
            }),
        })
        .id('FieldPercentage');

    static schema = new SchemaStarter(fieldTypeOf(FieldPercentage.fieldType), FieldPercentage.schemaRaw);

    constructor(field: IFieldPercentage) {
        super(field, FieldPercentage.schema);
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

        let joi = Joi.number();
        if (this.options?.min !== undefined) {
            joi = joi.min(this.options.min);
        }
        if (this.options?.max !== undefined) {
            joi = joi.max(this.options.max);
        }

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

        const output = joi.validate(value);
        if (output.error) {
            throw new ValidationError({
                path: this._path,
                message: output.error.details[0].message,
            });
        }
        if (output.value === undefined || output.value === null) {
            return output.value;
        }

        let fraction = output.value as number;
        if (this.options?.precision !== undefined) {
            const factor = Math.pow(10, this.options.precision);
            fraction = Math.round(fraction * factor) / factor;
        }
        return fraction;
    }

    public getDefinition(): IFieldPercentage {
        return {
            ...super.getDefinition(),
            fieldType: FieldPercentage.fieldType,
            defaultValue: this.defaultValue,
            options: this.options,
        };
    }
}
