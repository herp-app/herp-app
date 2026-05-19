import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldStringOptions extends IFieldOptions {
    
}


export interface IFieldString extends IField<IFieldStringOptions> {
    fieldType: "string";
    defaultValue?: string;
}
