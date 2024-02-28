import { IField, IFieldOptions } from "../IFields";

export interface IFieldPasswordOptions extends IFieldOptions {
    
}


export interface IFieldPassword extends IField<IFieldPasswordOptions> {
    fieldType: "password";
    defaultValue?: string;
}
