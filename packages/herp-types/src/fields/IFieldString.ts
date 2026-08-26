import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldStringOptions extends IFieldOptions {
    /** Normal-form validation: `email` (also lowercased on write) or `url`. */
    format?: "email" | "url";
}


export interface IFieldString extends IField<IFieldStringOptions> {
    fieldType: "string";
    defaultValue?: string;
}
