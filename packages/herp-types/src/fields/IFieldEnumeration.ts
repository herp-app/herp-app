import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldEnumerationOptions extends IFieldOptions {
    
}


export interface IFieldEnumeration extends IField<IFieldEnumerationOptions> {
    fieldType: "enumeration";
    defaultValue?: string;
    items: {[key: string]: string}
}
