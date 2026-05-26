import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldReferenceOptions extends IFieldOptions {
    
}


export interface IFieldReference extends IField<IFieldReferenceOptions> {
    fieldType: "reference";
    defaultValue?: string;
    reference: {
        type: string;
        filter?: string;
    }
}
