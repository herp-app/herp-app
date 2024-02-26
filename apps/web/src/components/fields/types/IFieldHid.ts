import { IField, IFieldOptions } from "../IFields";

export interface IFieldHidOptions extends IFieldOptions {
    
}


export interface IFieldHid extends IField<IFieldHidOptions> {
    fieldType: "hid";
    idType: string;
}
