import type { IField, IFieldOptions } from "../IFields.js";

/**
 * @file The enumeration field contract: fixed items or the items of a list, each item a document
 * `{ label, color, icon, … }` or its label alone. An item colour is a colour (`isColorValue`).
 */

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


/**
 * One item of an enumeration: its label plus optional presentation, extensible. The same shape as a
 * list item (`IListItem`) without its `key`, so items taken from a list map onto it unchanged.
 */
export interface IEnumerationItem {
    /** The label shown for the key; translated when shown. */
    label: string;
    /** Chip colour: a herp-ui colour (e.g. `teal`), a semantic name (e.g. `success`) or `#rrggbb` (see `isColorValue`). */
    color?: string;
    /** Material Icons name shown before the label (chips, lists). */
    icon?: string;
    /** List item fields (`symbol`, `active`, `factor`, …) and later extensions. */
    [itemField: string]: unknown;
}

/**
 * An item as configurations write it: the item document, or the label alone (the shorthand every
 * enumeration used before items became documents; it stays valid and means `{ label }`).
 */
export type EnumerationItemInput = string | IEnumerationItem;

export interface IFieldEnumeration extends IField<IFieldEnumerationOptions> {
    fieldType: "enumeration";
    defaultValue?: string;
    /**
     * The selectable keys with their items. The core serves every item as a document; ymls and code
     * may still use the label shorthand. Read items through `enumerationItem` / `enumerationItems`
     * (herp-types/utils), which take both shapes.
     */
    items: {[key: string]: EnumerationItemInput};
    /**
     * Extra per-item data carried along when items come from a list
     * (`symbol`, `active`, itemFields like `color`). Widgets read known keys;
     * absent for plain inline enums. The same data now also sits on the item documents.
     */
    itemsMeta?: {[key: string]: {[itemField: string]: unknown}};
}
