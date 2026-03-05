import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IFieldSerial as IFieldSerialBase } from 'herp-types';
import type { OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import IndexProvider from '../../utils/indexProvider/index.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import { format as formatDate } from 'date-fns';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import ReferenceValue from './ReferenceValue.js';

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
    static fieldInformation = { label: "Serial", description: "An auto-generated serial number field" };

    private _format: string;

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__serial").toString()),
            fieldType: Joi.string().valid('serial').required(),
            defaultValue: Joi.string().optional(),
            format: Joi.string().required(),
        })
        .id('FieldSerial');

    static schema = new SchemaStarter("Field__" + FieldSerial.fieldType, FieldSerial.schemaRaw);

    /**
     * Creates an instance of FieldSerial.
     * @param {IFieldSerial)} field configuration of the fields behavior
     * @memberof FieldSerial
     */
    constructor(field: IFieldSerial) {
        super(field, FieldSerial.schema);
        this._format = field.format;
    }

    private _generateSerialNumber(format: string) {
        // date token
        const regexDate = /%date\((.*?)\)%/gi;
        format = format.replace(regexDate, (match: string) => {
            const matches: Array<any> = new RegExp(regexDate).exec(match);
            const dateString: string = String(matches[1]);
            return formatDate(new Date(), dateString);
        });

        // generate token
        const regexGenerate = /%generate\((\d+),(.*?)\)%/gi;
        format = format.replace(regexGenerate, (match: string) => {
            const matches: Array<any> = new RegExp(regexGenerate).exec(match);
            const generateLength: number = Number(matches[1]);
            const generateCharacters: string = String(matches[2]);
            let generated = "";
            for (var i = 0, n = generateCharacters.length; i < generateLength; ++i) {
                generated += generateCharacters.charAt(Math.floor(Math.random() * n));
            }
            return generated;
        });

        // index token
        const regexIndex = /%index\((.*?)\)%/gi;
        format = format.replace(regexIndex, (match: string) => {
            const [indexName, numberLength] = new RegExp(regexIndex).exec(match)[1].split(',');
            IndexProvider.registerIndex(indexName);
            let index = String(IndexProvider.indexUp(indexName).value);
            while (index.length < Number(numberLength)) {
                index = '0' + index;
            }
            return index;
        });
        // parentIndex token
        const regexParentIndex = /%parentIndex\((.*?)\)%/gi;
        format = format.replace(regexParentIndex, (match: string) => {
            const [numberLength] = new RegExp(regexParentIndex).exec(match)[1].split(',');

            const arrayIndexParent = this._path[this._path.length - 2];
            if (Number(arrayIndexParent) >= 0) {
                let index = String(Number(arrayIndexParent) + 1);
                while (index.length < Number(numberLength)) {
                    index = '0' + index;
                }
                return index;
            }
            return '1';
        });

        return format;
    }

    /**
     * Validates and returns the value. If not valid it throws an error. It also sets defaultValue if value is undefined and reset value if field is protected
     *
     * @param {ValidationMode} [validationMode] create or update validation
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
