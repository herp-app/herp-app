import type { IField, IFieldOptions } from "../IFields.js";

export interface IFieldReferenceBackwardsOptions extends IFieldOptions {
    
}


export interface IFieldReferenceBackwards extends IField<IFieldReferenceBackwardsOptions> {
    fieldType: "referenceBackwards";
    defaultValue?: string;
    reference: {
        type: string;
        field: string;
        fieldKey: string;
        labelField?: string;
    }
}
