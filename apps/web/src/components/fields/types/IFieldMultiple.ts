import { IField, IFieldOptions } from "../IFields";

export interface IFieldMultipleOptions extends IFieldOptions {
    min?: number;
    max?: number;
}


export interface IFieldMultiple<T extends IField = IField> extends IField<IFieldMultipleOptions> {
    fieldType: "multiple";
    items: T;
    defaultValue?: Array<unknown>;
}
