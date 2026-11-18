import type { IValidationOptions } from '../../schemas/ISchema.js';
import type { IEnumerationItem, IFieldEnumeration as IFieldEnumerationBase, Hid } from 'herp-types';
import { enumerationItems, fieldTypeOf } from 'herp-types';
import type { MakeHidOptional, OverrideKeys } from '../../utils/TypescriptHelpers.js';
import Joi from "joi";
import _ from 'lodash';
import { StorageTypes } from '../../../adapters/MongoAdapter.js';
import Field from '../Field.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import SchemaStarter from '../../schemas/SchemaStarter.js';
import ValidationError from '../../schemas/ValidationError.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import { getListServiceInstance } from '../../lists/listServiceAccessor.js';
import { isColorValue, toColorValue } from 'herp-types/utils';

/**
 * @file The enumeration field type. Its value is one key out of fixed items or the items of a list
 * configuration. An item is a document `{ label, color, icon, … }` (the shape of a list item without
 * its key, open for more fields); the label alone stays valid as a shorthand in ymls and code, and
 * the field serves every item as a document. Inactive list items stay valid for stored values but are refused when authoring.
 * On an update it follows the rule of every field: an absent value keeps the stored key, also for an
 * optional enumeration, and a null empties it. An item colour must be a colour (`isColorValue`); an
 * older MUI colour name becomes its herp-ui colour.
 */


/** The item with its colour in its current form: an older MUI colour name becomes its herp-ui colour. */
function withColorValue(item: IEnumerationItem): IEnumerationItem {
    return item.color === undefined ? item : { ...item, color: toColorValue(item.color) as string };
}

export interface IFieldEnumeration extends OverrideKeys<MakeHidOptional<IFieldEnumerationBase>, {
    bundle: string | Hid<"Bundle">;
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
    declare public readonly options: IFieldEnumeration["options"];
    /** Every item as a document, shorthand labels included (`{ label }`). */
    public readonly items: { [key: string]: IEnumerationItem };
    /** Extra per-item data when items come from a list (symbol, active, itemFields like color). */
    public readonly itemsMeta?: IFieldEnumeration["itemsMeta"];
    /** Keys that stay VALID for stored values but are rejected on authoring. */
    private readonly _inactiveKeys = new Set<string>();

    /** An item colour: an older MUI colour name becomes its herp-ui colour, anything that is no colour is refused. */
    private static readonly _itemColor: Joi.CustomValidator<string> = (value, helpers) => {
        const color = toColorValue(value);
        return isColorValue(color) ? color : helpers.error("any.invalid");
    };

    static schemaRaw: Joi.ObjectSchema = Field.schemaRaw
        .keys({
            _hid: Joi.string().default(() => new HerpId("Field__enumeration").toString()),
            fieldType: Joi.string().valid('enumeration').required().label("Field Type"),
            defaultValue: Joi.string().optional().label("Default Value"),
            // An item document (label, colour, icon, more fields of a list item kept), or its label alone.
            items: Joi.object().pattern(Joi.string(), Joi.alternatives().try(
                Joi.object({
                    label: Joi.string().required().label("Label"),
                    color: Joi.string().optional().custom(FieldEnumeration._itemColor, "colour").label("Color"),
                    icon: Joi.string().optional().label("Icon"),
                }).unknown(true),
                Joi.string(),
            )).label("Items").meta({fieldType: "keyValue"}),
            options: Field.schemaOptions.keys({
                itemsSource: Joi.string().optional().label("Items Source")
                    .description("Name of a list configuration to take the items from"),
                itemsFilter: Joi.object().pattern(/./, Joi.any()).optional().label("Items Filter")
                    .description("Subset match on list item fields, e.g. dimension: area"),
                itemsSubset: Joi.array().items(Joi.string()).optional().label("Items Subset")
                    .description("Restriction to explicit item keys, applied after source resolution"),
            }),
        })
        .id('FieldEnumeration');

    static schema = new SchemaStarter(fieldTypeOf(FieldEnumeration.fieldType), FieldEnumeration.schemaRaw);

    /**
     * Creates an instance of FieldEnumeration.
     * @param {IFieldEnumeration)} field configuration of the fields behavior
     * @memberof FieldEnumeration
     */
    constructor(field: IFieldEnumeration) {
        super(field, FieldEnumeration.schema);

        const itemsSource = field.options?.itemsSource;
        if (!itemsSource) {
            this.items = _.mapValues(enumerationItems(field), withColorValue);
            return;
        }

        // Items come from a list configuration, resolved ONCE at construction
        // (config load). ALL list items become valid keys so stored values
        // survive a deactivation; authoring rejects inactive keys in validate.
        // Throws while ListService is not ready — FieldService's retry loop
        // handles ordering, a truly missing list stays a config-load error.
        const listItems = getListServiceInstance().getItems(itemsSource, field.options?.itemsFilter) as Array<{ key: string; label: string; active?: boolean }>;

        const subset = field.options?.itemsSubset;
        const items: { [key: string]: IEnumerationItem } = {};
        const itemsMeta: NonNullable<IFieldEnumeration["itemsMeta"]> = {};
        for (const item of listItems) {
            if (subset && subset.length > 0 && !subset.includes(item.key)) {
                continue;
            }
            // The list item without its key is the enumeration item (label, symbol, colour, …).
            items[item.key] = withColorValue(_.omit(item, ["key"]) as IEnumerationItem);
            const meta = _.omit(items[item.key], ["label"]);
            if (Object.keys(meta).length > 0) {
                itemsMeta[item.key] = meta;
            }
            if (item.active === false) {
                this._inactiveKeys.add(item.key);
            }
        }

        this.items = items;
        this.itemsMeta = Object.keys(itemsMeta).length > 0 ? itemsMeta : undefined;
        // Deliberately NOT written into _values: raw config values round-trip
        // to yml (config saveBack), so derived data lives only on the instance
        // and in getDefinition() — which the populate paths serve.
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
        
        // An update that leaves the field out keeps its value, as every field type does: a partial
        // update (a workflow's update node, an app writing one field) must not clear the others.
        // This holds for an optional enumeration too. Clearing is an explicit null, which the input
        // widget sends (reset below).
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

        // A deactivated list item stays readable but is rejected on authoring
        // (same semantics as vocabulary terms) — unless the value is unchanged.
        const isAuthoring = validationMode === ValidationMode.create || validationMode === ValidationMode.update;
        if (isAuthoring && typeof output === "string" && this._inactiveKeys.has(output) && output !== valueBeforeUpdate) {
            throw new ValidationError({
                path: this._path,
                message: `"${this.items[output]?.label ?? output}" is no longer offered and cannot be selected.`,
            });
        }

        return output;
    }

    public getDefinition(): IFieldEnumeration {
        return {
            ...super.getDefinition(),
            fieldType: FieldEnumeration.fieldType,
            defaultValue: this.defaultValue,
            items: this.items,
            ...(this.itemsMeta ? { itemsMeta: this.itemsMeta } : {}),
        };
    }
}
