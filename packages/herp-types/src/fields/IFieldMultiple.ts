import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldMultipleOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldMultiple<T extends IField = IField> extends IField<IFieldMultipleOptions> {
    fieldType: "multiple";
    items: T;
    defaultValue?: Array<unknown>;
}
