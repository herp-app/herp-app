import type { IList, IListItem } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import Joi from "joi";
import BaseCollection from "../fields/BaseCollection.js";
import Field from "../fields/Field.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { ValidationMode } from "../schemas/ISchema.js";
import ValidationError from "../schemas/ValidationError.js";

/** @file The List configuration class: a curated list whose items it validates against the base fields and its own `itemFields`. */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** The four base item fields every list carries; everything else must be declared in `itemFields`. */
const BASE_ITEM_KEYS = new Set(["key", "label", "symbol", "active"]);

const BASE_ITEM_SCHEMA = Joi.object().keys({
    key: Joi.string().required(),
    label: Joi.string().required(),
    symbol: Joi.string().optional(),
    active: Joi.boolean().optional(),
}).unknown(true);

/**
 * A curated configuration list (`type: list`). Items are validated here rather
 * than in the ListSchema, because the item shape is composed at runtime: the
 * fixed base fields plus the list's own `itemFields` definitions —
 * a static schema cannot express that.
 */
export default class List extends BaseCollection {

    declare protected _values: IList & IValues;
    public get values(): IList & IValues {
        return this._values;
    }

    public readonly name: string;
    public readonly label: string;
    public readonly itemFields?: IList["itemFields"];

    private readonly _items: Array<IListItem> = [];
    private readonly _itemsByKey = new Map<string, IListItem>();

    constructor(values: IList, schema: SchemaBase) {
        super(values as unknown as IValues, schema);
        this.name = values.name;
        this.label = values.label;
        this.itemFields = values.itemFields;

        // Instantiate the item fields once; getFieldInstance throws on a broken
        // definition, which surfaces as a config-load error for the whole list.
        const itemFieldInstances: { [name: string]: Field } = {};
        for (const [fieldName, definition] of Object.entries(values.itemFields ?? {})) {
            const fieldDefinition = definition as unknown as IField;
            itemFieldInstances[fieldName] = getFieldInstance({
                type: "field",
                bundle: SYSTEM_BUNDLE,
                label: fieldName,
                ...fieldDefinition,
                name: fieldName,
            } as IField) as Field;
        }

        if (!Array.isArray(values.items)) {
            throw new ValidationError({ path: [this.name, "items"], message: "A list needs an items array." });
        }

        for (const [index, rawItem] of values.items.entries()) {
            const validated = BASE_ITEM_SCHEMA.validate(rawItem);
            if (validated.error) {
                throw new ValidationError({
                    path: [this.name, "items", String(index)],
                    message: validated.error.details[0].message,
                });
            }
            const item = validated.value as IListItem;

            if (this._itemsByKey.has(item.key)) {
                throw new ValidationError({
                    path: [this.name, "items", item.key],
                    message: `Duplicate item key "${item.key}".`,
                });
            }

            for (const key of Object.keys(item)) {
                if (!BASE_ITEM_KEYS.has(key) && !itemFieldInstances[key]) {
                    throw new ValidationError({
                        path: [this.name, "items", item.key],
                        message: `"${key}" is not an item field of this list.`,
                    });
                }
            }

            for (const [fieldName, instance] of Object.entries(itemFieldInstances)) {
                try {
                    const value = instance.validate({ validationMode: ValidationMode.create }, item[fieldName]);
                    if (value === undefined) {
                        delete item[fieldName];
                    } else {
                        item[fieldName] = value;
                    }
                } catch (e) {
                    const message = e instanceof ValidationError ? e.message : String(e);
                    throw new ValidationError({
                        path: [this.name, "items", item.key, fieldName],
                        message,
                    });
                }
            }

            this._items.push(item);
            this._itemsByKey.set(item.key, item);
        }
    }

    public get items(): Array<IListItem> {
        return this._items;
    }

    public getItem(key: string): IListItem | undefined {
        return this._itemsByKey.get(key);
    }
}
