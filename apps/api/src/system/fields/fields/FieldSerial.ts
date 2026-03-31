import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldSerial as IFieldSerialBase } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import ReferenceValue from './ReferenceValue.js';
import { parse, resolveExpressions } from 'herp-expressions';
import ContextService from '../../contexts/ContextService.js';

export interface IFieldSerial extends OverrideKeys<IFieldSerialBase, {
    bundle: string | ReferenceValue<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}> {}
import HerpId from '../../utils/idProvider/IdProvider.js';


/**
 * A field handling serial number. This is mainly for human identification and is customizable
 *
 * @export
 * @class FieldSerial
 * @extends {Field}
 */
export default class FieldSerial extends Field {
    public readonly storageType = StorageTypes.String;

    static fieldType: IFieldSerial["fieldType"] = 'serial';
    static fieldInformation = { 
        label: "Serial", 
        description: "An auto-generated serial number field",
        expressions: {
            mode: "store",
            allowed: ['index', 'date', 'generate', 'parentIndex', 'text'],
        },
    };

    private _format: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__serial").toString()),
            fieldType: Joi.string().valid('serial').required(),
            defaultValue: Joi.string().optional(),
            format: Joi.string().required().label("Format").meta({
                expressions: { mode: 'store', allowed: ['index', 'date', 'generate', 'parentIndex', 'text'] },
            }),
        })
        .id('FieldSerial');

    static schema = new SchemaStarter("Field__" + FieldSerial.fieldType, FieldSerial.schemaRaw);

    /**
     * Creates an instance of FieldSerial.
     * @param {IFieldSerial)} field configuration of the fields behavior
     * @memberof FieldSerial
     */
    constructor(field: IFieldSerial) {
        super({
            ...field,
            expressions: {
                mode: 'resolve',
                allowed: ['index', 'date', 'generate', 'parentIndex', 'text'],
            },
        }, FieldSerial.schema);
        this._format = field.format;
    }

    private _generateSerialNumber(format: string) {
        const expressions = parse(format);

        const resolverContext = {
            ...ContextService.getInstance().getSystemResolverContext(),
            indices: {
                _parent: Number(this._path[this._path.length - 2]) >= 0
                    ? Number(this._path[this._path.length - 2]) + 1
                    : 1,
            },
        };

        return String(resolveExpressions(expressions, resolverContext));
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {IValidationOptions} validationOptions create or update validation
     * @param {unknown} [value] the data to validate
     * @param {unknown} [valueBeforeUpdate] holds the old data before overwritten by value in case of an update
     * @return {*}  {unknown}
     * @memberof FieldSerial
     */
    public validate(validationOptions: IValidationOptions, value?: unknown, valueBeforeUpdate?: unknown): unknown {
        const { validationMode } = validationOptions;

        // its a non changing update - no value should be updated
        if (validationMode === ValidationMode.update && valueBeforeUpdate !== undefined) {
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
            this._format !== undefined &&
            value === undefined &&
            valueBeforeUpdate === undefined
        ) {
            if (this.optional === true) {
                return this.defaultValue;
            } else {
                return this._generateSerialNumber(this._format);
            }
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
        let joi = Joi.string().allow(null);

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
        output = output.value;

        return output;
    }

    public getDefinition(): IFieldSerial {
        return {
            ...super.getDefinition(),
            fieldType: FieldSerial.fieldType,
            format: this._format,
        } as IFieldSerial;
    }
}
