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
}


export interface IFieldMultiple<T extends IField = IField> extends IField<IFieldMultipleOptions> {
    fieldType: "multiple";
    items: T;
    defaultValue?: Array<unknown>;
}
