import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldHidOptions extends IFieldOptions {
    
}


export interface IFieldHid extends IField<IFieldHidOptions> {
    fieldType: "hid";
    idType: string;
}
