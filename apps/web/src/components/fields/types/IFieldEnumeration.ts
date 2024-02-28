import { IField, IFieldOptions } from "../IFields";

export interface IFieldEnumerationOptions extends IFieldOptions {
    
}


export interface IFieldEnumeration extends IField<IFieldEnumerationOptions> {
    fieldType: "enumeration";
    defaultValue?: string;
    items: {[key: string]: string}
}
