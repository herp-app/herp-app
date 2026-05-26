import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldDateOptions extends IFieldOptions {
    
}


export interface IFieldDate extends IField<IFieldDateOptions> {
    fieldType: "date";
    defaultValue?: string;
}
