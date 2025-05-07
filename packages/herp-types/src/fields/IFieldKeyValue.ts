import { IField, IFieldOptions } from "../IFields";


type KeyValue = {[key: string]: unknown};

export interface IFieldKeyValueOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldKeyValue extends IField<IFieldKeyValueOptions> {
    items: string | IField;
    defaultValue?: KeyValue;
}
