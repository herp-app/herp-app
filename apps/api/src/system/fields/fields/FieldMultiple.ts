import Joi from "joi";
import Field from "../Field.js";
import type { IField } from "../Field.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import type { FieldPosition, IFieldWithSubFields, IValidationOptions } from "../../schemas/ISchema.js";
import Schema from "../../schemas/Schema.js";
import SchemaStarter from "../../schemas/SchemaStarter.js";
import ValidationError from "../../schemas/ValidationError.js";
import { StorageTypes } from "../../../adapters/MongoAdapter.js";
import { getFieldServiceInstance } from "../fieldServiceAccessor.js";
import type { IFieldMultiple as IFieldMultipleBase, IFieldOptions, Hid } from "herp-types";
import { fieldTypeOf, joinType } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import { ITEM_HID_TYPE, itemHidOf } from "herp-types/utils";

/**
 * @file The multiple field type. Its value is a list of items of one field. The items have a
 * sub-schema of their own, named `Field__multiple__items`. Empty items (null, undefined and "") are
 * dropped, so a list keeps its 0 and false items. A validation error of the list carries no value,
 * because the items can be sensitive.
 */

/**
 * The items without the empty ones: null, undefined and "". The web adds a new list row as "", so
 * a row the user left empty is not stored. Not `_.compact`: it also drops 0 and false.
 */
function withoutEmptyItems(items: Array<unknown>): Array<unknown> {
    return items.filter((item) => item !== null && item !== undefined && item !== "");
}

export interface IFieldMultipleOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldMultiple extends OverrideKeys<IFieldMultipleBase, {
    bundle: string | Hid<"Bundle">;
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
    defaultValue?: Array<unknown>;
    items: Hid<"Field"> | string | IField;
}> {}

/**
 * A field handling multiple values of a field
 *
 * @export
 * @class FieldString
 * @extends {Field}
 */
export default class FieldMultiple extends Field implements IFieldWithSubFields {
    
    static fieldType: IFieldMultiple["fieldType"] = "multiple";
    static fieldInformation = { label: "Multiple", description: "An array of repeated items" };

    public readonly storageType = StorageTypes.Array;
    declare public readonly defaultValue: Array<unknown>;
    declare public readonly options: IFieldMultiple["options"];

    private _itemsSchema: Schema;
    private _protectedIndexes: {
        [keys: number]: Array<FieldPosition>;
    } = {};
    private _protectedWildcard: Array<FieldPosition> = [];

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw.keys({
        _hid: Joi.string().default(() => new HerpId("Field__multiple").toString()),
        fieldType: Joi.string().valid('multiple').required(),
        items: Joi.any(),
        defaultValue: Joi.array().items(
            Joi.any()
        ),
        options: Field.schemaOptions.keys({
            min: Joi.number().optional(),
            max: Joi.number().optional(),
            updateItems: Joi.string().valid("merge", "replace").optional(),
            stableItemIds: Joi.boolean().optional(),
        }),
        unique: Joi.forbidden(),
    }).id('FieldMultiple');
    
    static schema = new SchemaStarter(fieldTypeOf(FieldMultiple.fieldType), FieldMultiple.schemaRaw);

    /**
     * Creates an instance of FieldString.
     * @param {IFieldString)} field configuration of the fields behavior
     * @memberof FieldMultiple
     */
    constructor(field: IFieldMultiple) {
        super(
            field, 
            FieldMultiple.schema,
        );

        try {

            // value is a populated IField object (typeof object, not a
            // String wrapper).
            if (field.items && typeof field.items === "object" && !(field.items instanceof String)) {
                this._itemsSchema = new Schema(joinType(fieldTypeOf(FieldMultiple.fieldType), "items"), { generateHid: false }).load({items: field.items as IField});
            }

            // value is a reference — primitive hid string or legacy
            // String-wrapper. Look up the populated IField via FieldService.
            if (typeof field.items === "string" || field.items instanceof String) {
                const id: string = String(field.items);
                const fieldInstance = getFieldServiceInstance().getFieldById(id);
                if (!fieldInstance) {
                    throw Error(`The field items with reference to ${id} is not available. Maybe this field does not exist or the loading order is wrong.`);
                }
                field.items = id;

                this._itemsSchema = new Schema(joinType(fieldTypeOf(FieldMultiple.fieldType), "items"), { generateHid: false }).load({items: fieldInstance.values});
            }

            

        } catch (e) {
            if (e instanceof ValidationError) {
                throw new ValidationError({
                    path: this._path, 
                    message: e.message,
                });
            }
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
        if (validationOptions.keepEmptyValues && Array.isArray(value) && value.length === 0) {
            return [];
        }

        // validate data
        let joi = Joi.array().items(
            Joi.any(),
        );

        // this field is required
        if (
            [
                ValidationMode.update,
                ValidationMode.saveLoad,
                ValidationMode.saveRead,
            ].indexOf(validationMode) === -1
            && !valueBeforeUpdate 
            && this.optional !== true
            && this.options?.min !== 0
        ) {
            joi = joi.required().min(1);
        }

        // min value option is set:
        if (this.options?.min) {
            joi = joi.min(this.options.min);
        }

        // max value option is set:
        if (this.options?.max) {
            joi = joi.max(this.options.max);
        }

        // validation
        const joiValidation = joi.validate(value);
        if (joiValidation.error) {
            // No value in the error: its message goes to the client and to the system log, and the
            // items can be sensitive (a list of tokens). FieldKeyValue does the same.
            throw new ValidationError({
                path: this._path, 
                message: "Field: " + joiValidation.error.details[0].message,
            });
        }
        let validValues = joiValidation.value;

        // "replace" update semantics: the sent array is authoritative, items
        // are validated without a previous value. The default index-pairing
        // below grafts old item keys onto whatever item now sits at the same
        // position — wrong for reorderable lists (workflow nodes/edges).
        const replaceItems = this.options?.updateItems === "replace";
        // Stable item ids: an item without `_hid` gets one, and an update pairs new and previous
        // items by that id — reordering keeps each item's identity (see IFieldMultipleOptions).
        const stableItemIds = this.options?.stableItemIds === true;

        // validate items on creation
        if ((validationMode !== ValidationMode.update || replaceItems) && Array.isArray(validValues)) {
            validValues.forEach((entry, index) => {
                // we are using a schema with a single field to validate each entry.
                const tmpSchema = this._itemsSchema;
                tmpSchema.fields.items.setPath([...this._path, String(index)]);
                const item = stableItemIds ? this._withItemHid(entry) : entry;
                validValues[index] = tmpSchema.build({items: item}, undefined, validationOptions).values.items;
            });
        }


        // validate items on update
        if (validationMode === ValidationMode.update && !replaceItems && Array.isArray(validValues) && Array.isArray(valueBeforeUpdate)) {
            for (let index = 0; index < validValues.length; index++) {
                let valueToUpdate = stableItemIds ? this._withItemHid(validValues[index]) : validValues[index];
                // The previous item: the one with the same id when ids are stable, else the one at the same index.
                const previousItem = stableItemIds
                    ? valueBeforeUpdate.find((candidate) => itemHidOf(candidate) !== undefined && itemHidOf(candidate) === itemHidOf(valueToUpdate))
                    : valueBeforeUpdate[index];

                // both has the index so we have to check for protections by using a schema with a single field.
                const tmpSchema = this._itemsSchema;
                // Stamp the ITEM FIELD like the create loop does — stamping the
                // schema would give every nested path a bogus "items" segment.
                tmpSchema.fields.items.setPath([...this._path, String(index)]);

                // apply all field related protections
                if (this._protectedIndexes.hasOwnProperty(index)) {
                    this._protectedIndexes[index].forEach(protection => {
                        if (protection === undefined) {
                            valueToUpdate = previousItem;
                        } else {
                            tmpSchema.protectField("items." + protection);
                        }
                    });
                }

                // apply all wildcard protections
                this._protectedWildcard.forEach(protection => {
                    tmpSchema.protectField("items." + protection);
                });

                validValues[index]  = tmpSchema.build({items: valueToUpdate}, previousItem === undefined ? undefined : {items: previousItem}, validationOptions).values.items;
            }
        }

        // On update, an explicitly provided array is authoritative — return it
        // (even when empty) so emptying a list actually clears it. Collapsing an
        // empty array to `undefined` here is read upstream (Schema.build /
        // `value === undefined` checks) as "field not provided" → the old value
        // is kept, making a multiple field impossible to empty. A genuinely
        // absent value (`value === undefined`) is already handled earlier, so
        // reaching here with an array means it was sent on purpose.
        if (validationMode === ValidationMode.update && Array.isArray(value)) {
            return withoutEmptyItems(validValues);
        }
        return validValues && validValues.length > 0 ? withoutEmptyItems(validValues) : undefined; // removes all null, undefined elements of the array
    }


    /** A document / block item with its stable id — minted here when the item arrives without one. */
    private _withItemHid(entry: unknown): unknown {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
            return entry;
        }
        if (itemHidOf(entry) !== undefined) {
            return entry;
        }
        return { ...(entry as Record<string, unknown>), _hid: new HerpId(ITEM_HID_TYPE).toString() };
    }

    public protect(fieldPath?: FieldPosition): this {
        const newField = this;
        if (!fieldPath) {
            newField._protected = true;
        } else {
            const paths = fieldPath.split(".");
            const path0: number = Number(paths[0]);

            if (!Number.isNaN(path0)) {
                const protectionPath = paths.length > 1 ? paths.slice(1, paths.length).join(".") : undefined;

                if (!newField._protectedIndexes.hasOwnProperty(path0)) {
                    newField._protectedIndexes[path0] = [protectionPath];
                }

                newField._protectedIndexes[path0].push(protectionPath);

            } else if (paths[0] === "*") {
                newField._protectedWildcard.push(paths.length > 1 ? paths.slice(1, paths.length).join(".") : undefined);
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



    public getDefinition(): IFieldMultiple {
        return {
            ...super.getDefinition(),
            fieldType: FieldMultiple.fieldType,
            defaultValue: this.defaultValue,
            items: this._itemsSchema.getDefinition().items,
        };
    }

    public getSubSchema(): Schema {
        return this._itemsSchema;
    }
}