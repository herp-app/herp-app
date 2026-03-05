import Joi from "joi";
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import IndexProvider from '../../utils/indexProvider/index.js';
import Field from '../Field.js';
import type { IField } from '../Field.js';
import type { IValidationOptions } from '../../schemas/ISchema.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import type { IFieldNumber as IFieldNumberBase, IFieldNumberOptions } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import HerpId from '../../utils/idProvider/IdProvider.js';


export interface IFieldNumber extends OverrideKeys<IFieldNumberBase, IField<IFieldNumberOptions>> {}


/**
 * A field handling number values
 *
 * @export
 * @class FieldNumber
 * @extends {Field}
 */
export default class FieldNumber extends Field {
    static fieldType = 'number';
    static fieldInformation = { label: "Number", description: "A numeric field with optional min/max constraints" };

    public readonly storageType = StorageTypes.Number;
    declare public readonly defaultValue: number | string;
    declare public readonly options: IFieldNumber["options"];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__number").toString()),
            fieldType: Joi.string().valid('number').required().label("Field Type"),
            defaultValue: Joi.alternatives([Joi.number().optional(), Joi.string().optional()]).optional().label("Default Value"),
            options: Field.schemaOptions.keys({
                min: Joi.number().optional().label("Minimum"),
                max: Joi.number().optional().label("Maximum"),
            }),
        })
        .id('FieldNumber');

    static schema = new SchemaStarter("Field__" + FieldNumber.fieldType, FieldNumber.schemaRaw);

    /**
     * Creates an instance of FieldNumber.
     * @param {IFieldNumber)} field configuration of the fields behavior
     * @memberof FieldNumber
     */
    constructor(field: IFieldNumber) {
        super(field, FieldNumber.schema);
    }

    private _generateDefaultValue(format: string): number {
        // index token
        const regexIndex = /%index\((.*?)\)%/gi;
        format = format.replace(regexIndex, (match: string) => {
            const [indexName] = new RegExp(regexIndex).exec(match)[1].split(',');
            IndexProvider.registerIndex(indexName);
            let index = String(IndexProvider.indexUp(indexName).value);
            return index;
        });

        if (format) {
            return Number(format);
        }
        
        return 1;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldNumber
     */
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
            if (typeof this.defaultValue === "string") {
                return this._generateDefaultValue(this.defaultValue);
            }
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
        let joi = Joi.number();

        // min value option is set:
        if (this.options?.min) {
            joi = joi.min(this.options.min);
        }

        // max value option is set:
        if (this.options?.max) {
            joi = joi.max(this.options.max);
        }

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

    public getDefinition(): IFieldNumber {
        return {
            ...super.getDefinition(),
            fieldType: FieldNumber.fieldType,
            defaultValue: this.defaultValue,
            options: this.options,
        };
    }
}
