import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldSerialOptions extends IFieldOptions {
    
}


export interface IFieldSerial extends IField<IFieldSerialOptions> {
    fieldType: "serial";
    defaultValue?: string;
    format: string;
}
