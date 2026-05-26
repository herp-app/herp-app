import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldFilterOptions extends IFieldOptions {
    
}

export interface IFieldFilter extends IField<IFieldFilterOptions> {
    fieldType: "filter";
    filterSchema: string;
    defaultValue?: string;
}