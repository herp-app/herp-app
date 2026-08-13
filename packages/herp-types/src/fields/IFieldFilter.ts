import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldFilterOptions extends IFieldOptions {
    
}

export interface IFieldFilter extends IField<IFieldFilterOptions> {
    fieldType: "filter";
    /** Content type the filter is built against. A literal `Content__b__e`, OR a
     *  herp-expression resolved against `formValues` (client-side) to bind the
     *  filter to a dynamic sibling entity, e.g. `{{context(formValues:./entity)}}`. */
    filterSchema: string;
    /** Allow herp-expressions (pill / data input) in the filter values — a
     *  field-level opt-in independent of the form's `allowDataInput`. */
    allowDataInput?: boolean;
    defaultValue?: string;
}