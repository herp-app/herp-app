import { IField, IFieldOptions } from "../IFields";

export interface IFieldBooleanOptions extends IFieldOptions {
    
}


export interface IFieldBoolean extends IField<IFieldBooleanOptions> {
    fieldType: "boolean";
    defaultValue?: boolean;
}
