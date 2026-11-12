import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldStringOptions extends IFieldOptions {
    /**
     * Normal-form validation: `email` (also lowercased on write), `url`, or `color`
     * (a colour a chip can show, see `isColorValue`).
     */
    format?: "email" | "url" | "color";
}


export interface IFieldString extends IField<IFieldStringOptions> {
    fieldType: "string";
    defaultValue?: string;
}
