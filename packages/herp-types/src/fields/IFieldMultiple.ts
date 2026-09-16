import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldMultipleOptions extends IFieldOptions {
    min?: number;
    max?: number;
    /** How an update treats the item array.
     *  "merge" (default): items are validated pairwise against the previous
     *  item AT THE SAME INDEX, absent item keys keep their old value.
     *  "replace": the sent array is authoritative; items are validated
     *  without a previous value. Required when a list may be reordered or
     *  restructured (e.g. workflow nodes/edges) — index-pairing would graft
     *  old item properties onto unrelated new items. */
    updateItems?: "merge" | "replace";
    /** Every item carries a stable `_hid` (`Item.<24 hex>`): the API mints one
     *  for an item without it and, on update, pairs new and previous items by
     *  that id instead of by index — so reordering keeps each item's identity
     *  and other configuration (bindings, references into the list) can point
     *  at an item. The form assigns the id when an item is added. Only
     *  meaningful for document / block items. */
    stableItemIds?: boolean;
}


export interface IFieldMultiple<T extends IField = IField> extends IField<IFieldMultipleOptions> {
    fieldType: "multiple";
    items: T;
    defaultValue?: Array<unknown>;
}
