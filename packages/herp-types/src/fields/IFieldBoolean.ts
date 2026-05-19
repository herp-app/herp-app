import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldBooleanOptions extends IFieldOptions {
    
}


export interface IFieldBoolean extends IField<IFieldBooleanOptions> {
    fieldType: "boolean";
    defaultValue?: boolean;
}
