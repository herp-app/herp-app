import type { IField, IFieldOptions } from "../IFields.js";
import type { IListSort } from "../IFilter.js";

/**
 * @file The referenceBackwards field: a virtual list of the records of `reference.type` whose
 * `reference.fieldKey` points at this record, looked up on read and never stored.
 */

export interface IFieldReferenceBackwardsOptions extends IFieldOptions {
    
}


export interface IFieldReferenceBackwards extends IField<IFieldReferenceBackwardsOptions> {
    fieldType: "referenceBackwards";
    defaultValue?: string;
    reference: {
        type: string;
        field: string;
        fieldKey: string;
        labelField?: string;
        /**
         * Order of the looked-up records, like a list sort: field keys of the
         * referencing records to 1 (ascending) or -1 (descending), e.g.
         * `{ sequence: 1 }`. Ties break on the record id. Unset keeps the
         * storage order.
         */
        sort?: IListSort;
    }
}
