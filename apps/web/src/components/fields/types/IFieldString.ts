import { IField, IFieldOptions } from "../IFields";

export interface IFieldStringOptions extends IFieldOptions {
    
}


export interface IFieldString extends IField<IFieldStringOptions> {
    fieldType: "string";
    defaultValue?: string;
}
