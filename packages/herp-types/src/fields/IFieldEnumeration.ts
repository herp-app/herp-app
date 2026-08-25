import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldEnumerationOptions extends IFieldOptions {
    /**
     * Name of a `list` configuration to take the items from. When set, `items`
     * is resolved from the list at config load; inline `items` are ignored.
     */
    itemsSource?: string;
    /** Subset match on list item fields, e.g. `{ dimension: "area" }`. */
    itemsFilter?: { [itemField: string]: unknown };
    /** Restriction to explicit item keys, applied after source resolution. */
    itemsSubset?: Array<string>;
}


export interface IFieldEnumeration extends IField<IFieldEnumerationOptions> {
    fieldType: "enumeration";
    defaultValue?: string;
    items: {[key: string]: string}
    /**
     * Extra per-item data carried along when items come from a list
     * (`symbol`, `active`, itemFields like `color`). Widgets read known keys;
     * absent for plain inline enums.
     */
    itemsMeta?: {[key: string]: {[itemField: string]: unknown}};
}
