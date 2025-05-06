import { IField, IFieldOptions } from "../IFields";

export interface IFieldDateOptions extends IFieldOptions {
    
}


export interface IFieldDate extends IField<IFieldDateOptions> {
    fieldType: "date";
    defaultValue?: string;
}
