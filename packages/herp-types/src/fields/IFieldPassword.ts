import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldPasswordOptions extends IFieldOptions {
    
}


export interface IFieldPassword extends IField<IFieldPasswordOptions> {
    fieldType: "password";
    defaultValue?: string;
}
