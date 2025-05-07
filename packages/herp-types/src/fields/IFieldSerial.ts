import { IField, IFieldOptions } from "../IFields";

export interface IFieldSerialOptions extends IFieldOptions {
    
}


export interface IFieldSerial extends IField<IFieldSerialOptions> {
    fieldType: "serial";
    defaultValue?: string;
    format: string;
}
