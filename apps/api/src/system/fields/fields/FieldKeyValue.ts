import type { IField } from "../Field.js";
import type { FieldPosition, IFieldWithSubFields, IValidationOptions } from "../../schemas/ISchema.js";
import type { IFieldKeyValue as IFieldKeyValueBase, Hid } from "herp-types";
import { fieldTypeOf, joinType } from "herp-types";
import type { MakeHidOptional, OverrideKeys } from "../../utils/TypescriptHelpers.js";
import Joi from "joi";
import Field from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import Schema from "../../schemas/Schema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import _ from 'lodash';
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import { getFieldServiceInstance } from "../fieldServiceAccessor.js";

import HerpId from "../../utils/idProvider/IdProvider.js";

/**
 * @file The key-value field: a map whose entries all follow one items field. Each entry is
 * validated through a single-field schema stamped with the entry's key as last path segment. Every
 * key is an entry like any other, also one named like an Object.prototype member (toString,
 * constructor): an entry's stored value is looked up by an own key only, and no entry is dropped
 * for its name (a `__proto__` key aside). The built entries go into a new object, so the object
 * the caller passed in stays as it was. Required and min count the entries that are left after the
 * null entries are dropped, and an empty keyValue (`{}`) counts as no value for the required check
 * of a build (isEmptyValue).
 */

type KeyValue = {[key: string]: unknown};

export interface IFieldKeyValue extends OverrideKeys<MakeHidOptional<IFieldKeyValueBase>, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    items: string | IField;
}> {}


/**
 * A field handling multiple values of a field
 *
 * @export
 * @class FieldString
 * @extends {Field}
 */
export default class FieldKeyValue extends Field implements IFieldWithSubFields {
    
    static fieldType: IFieldKeyValue["fieldType"] = "keyValue";
    static fieldInformation = { label: "Key Value", description: "A key-value map" };

    public readonly storageType = StorageTypes.Object;
    declare public readonly defaultValue: KeyValue;
    declare public readonly options: IFieldKeyValue["options"];

    private _itemsSchema: Schema;
    /** Whether `items` was configured as a registered-field hid (string) —
     *  getDefinition must round-trip the same shape: an inline items object
     *  is no registered field, so serialising it as a hid would break every
     *  consumer that rebuilds the field from its definition. */
    private _itemsByReference: boolean;
    private _protectedIndexes: {
        [keys: number]: Array<FieldPosition>;
    } = {};

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__keyValue").toString()),
        fieldType: Joi.string().valid('keyValue').required(),
        items: Joi.any().required(),
        defaultValue: Joi.object().unknown(),
        options: Field.schemaOptions.keys({
            min: Joi.number().optional(),
            max: Joi.number().optional(),
        }),
        unique: Joi.forbidden(),
    }).id('FieldKeyValue');
    
    static schema = new SchemaStarter(fieldTypeOf(FieldKeyValue.fieldType), FieldKeyValue.schemaRaw);

    /**
     * Creates an instance of FieldString.
     * @param {IFieldString)} field configuration of the fields behavior
     * @memberof FieldMultiple
     */
    constructor(field: IFieldKeyValue) {
        super(
            field, 
            FieldKeyValue.schema,
        );

        this._itemsByReference = field.items !== undefined && typeof field.items === 'string';
        try {
            if (field.items !== undefined && typeof field.items  === 'string') {
                this._itemsSchema = new Schema(joinType(fieldTypeOf(FieldKeyValue.fieldType), "items"), { generateHid: false }).setField("items", getFieldServiceInstance().getFieldById(field.items));
            } else {
                this._itemsSchema = new Schema(joinType(fieldTypeOf(FieldKeyValue.fieldType), "items"), { generateHid: false }).load({'items': field.items as IField});
            }
        } catch (e) {
            throw e;
        }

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

        // no value is given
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

        // empty value when keep empty values
        if (validationOptions.keepEmptyValues && value === null) {
            return null;
        }

        // validate data. Required and min count the entries that are left at the end (see below).
        let joi = Joi.object().unknown();

        // this field is required
        const required = [
            ValidationMode.update,
            ValidationMode.saveLoad,
            ValidationMode.saveRead,
        ].indexOf(validationMode) === -1
            && !valueBeforeUpdate
            && this.optional !== true;
        if (required) {
            joi = joi.required();
        }

        // max value option is set:
        if (this.options?.max) {
            joi = joi.max(this.options.max);
        }

        // validation
        const joiValidation = joi.validate(value);
        if (joiValidation.error) {
            throw new ValidationError({
                path: this._path, 
                message: "Field: " + joiValidation.error.details[0].message,
            });
        }
        // Only read, never written. Joi gives back the caller's own object, and a caller can use
        // that object for more than one record (a bulk operand, a workflow input). So the built
        // entries go into a new list, and one record's entries never end up in the next one.
        const validValues = joiValidation.value as KeyValue | undefined;
        let entries: Array<[string, unknown]> = validValues !== null && typeof validValues === "object" ? Object.entries(validValues) : [];
        // The entries' paths end in their key; tell the fields below which segment that is.
        const entryOptions: IValidationOptions = {
            ...validationOptions,
            keyValuePaths: [...(validationOptions.keyValuePaths ?? []), [...this._path]],
        };

        // validate items on creation
        if (validationMode !== ValidationMode.update) {
            entries = entries.map(([index, entry]) => {
                // we are using a schema with a single field to validate each entry.
                const tmpSchema = this._itemsSchema;
                tmpSchema.fields.items.setPath([...this._path, String(index)]);
                return [index, tmpSchema.build({items: entry}, undefined, entryOptions).values.items];
            });
        }

        
        // validate items on update
        if (validationMode === ValidationMode.update && typeof validValues === "object" && typeof valueBeforeUpdate === "object") {
            const updated = _.merge({}, valueBeforeUpdate, validValues);
            // The stored entry under an own key only: a new key "valueOf" has no stored entry.
            const entryBefore = (index: string): unknown => valueBeforeUpdate !== null && Object.prototype.hasOwnProperty.call(valueBeforeUpdate, index) ? (valueBeforeUpdate as KeyValue)[index] : undefined;
            const updatedEntries: Array<[string, unknown]> = [];

            for (let [index, valueToUpdate] of Object.entries(updated)) {                
                // both has the index so we have to check for protections by using a schema with a single field.
                const tmpSchema = this._itemsSchema;
                // Stamp the ITEM FIELD like the create loop does — stamping the
                // schema would give every nested path a bogus "items" segment.
                tmpSchema.fields.items.setPath([...this._path, index]);

                // apply all field related protections
                if (this._protectedIndexes.hasOwnProperty(index)) {
                    this._protectedIndexes[index].forEach(protection => {
                        if (protection === undefined) {
                            valueToUpdate = entryBefore(index);
                        } else {
                            tmpSchema.protectField("items." + protection);
                        }
                    });
                }

                updatedEntries.push([index, tmpSchema.build({items: valueToUpdate}, {items: entryBefore(index)}, entryOptions).values.items]);
            }
            entries = updatedEntries;
        }

        // Without the null and undefined entries, and an empty keyValue for no value. Not `_.omitBy`:
        // it builds its result with `_.set`, which skips a key named "constructor" or "prototype",
        // so such an entry was lost.
        const output: KeyValue = Object.fromEntries(entries.filter(([key, entry]) => key !== "__proto__" && entry !== null && entry !== undefined));

        // Required and min count the entries that are left. A map of only null entries is no value,
        // so a create with {key: null} is refused for a required keyValue. Nothing sent stays no
        // value: min applies only to a sent map, like in Joi.
        let countJoi = Joi.object().unknown();
        if (required) {
            countJoi = countJoi.min(1);
        }
        if (this.options?.min) {
            countJoi = countJoi.min(this.options.min);
        }
        const countValidation = countJoi.validate(validValues === undefined ? undefined : output);
        if (countValidation.error) {
            throw new ValidationError({
                path: this._path,
                message: "Field: " + countValidation.error.details[0].message,
            });
        }
        return output;
    }


    /** An empty keyValue reads as `{}`, so `{}` counts as no value too (see Field.isEmptyValue). */
    public isEmptyValue(value: unknown): boolean {
        return value === undefined
            || (value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0);
    }


    public protect(fieldPath?: FieldPosition): this {
        const newField = this;
        if (!fieldPath) {
            newField._protected = true;
        } else {
            const paths = fieldPath.split(".");
            const path0: string = String(paths[0]);

            if (path0) {
                const protectionPath = paths.length > 1 ? paths.slice(1, paths.length).join(".") : undefined;

                if (!newField._protectedIndexes.hasOwnProperty(path0)) {
                    newField._protectedIndexes[path0] = [protectionPath];
                }

                newField._protectedIndexes[path0].push(protectionPath);

            }
        }
        return newField;
    }

    public forbid(fieldPath?: FieldPosition) {
        if (!fieldPath) {
            this._forbidden = true;
        } else {
            this._itemsSchema.forbidField("items." + fieldPath);
        }
    }



    public getDefinition(): IFieldKeyValue {
        return {
            ...super.getDefinition(),
            fieldType: FieldKeyValue.fieldType,
            defaultValue: this.defaultValue,
            items: this._itemsByReference
                ? this._itemsSchema.getDefinition().items._hid.toString()
                : this._itemsSchema.getDefinition().items,
        };
    }

    public getSubSchema(): Schema {
        return this._itemsSchema;
    }
}