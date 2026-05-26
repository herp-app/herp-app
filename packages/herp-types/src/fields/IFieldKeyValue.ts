import type { IField, IFieldOptions } from "../IFields.js";


type KeyValue = {[key: string]: unknown};

export interface IFieldKeyValueOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldKeyValue extends IField<IFieldKeyValueOptions> {
    items: string | IField;
    defaultValue?: KeyValue;
}
