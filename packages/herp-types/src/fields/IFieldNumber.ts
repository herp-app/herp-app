import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldNumberOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldNumber extends IField<IFieldNumberOptions> {
    fieldType: "number";
    defaultValue?: number;
}
