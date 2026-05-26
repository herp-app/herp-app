import type { IField, IFieldOptions } from "../IFields.js";
import type { ISchema } from "../ISchema.js";

export interface IFieldDocumentOptions extends IFieldOptions {
    
}


export interface IFieldDocument extends IField<IFieldDocumentOptions> {
    fieldType: "document";
    fields: ISchema;
    defaultValue?: ISchema;
}
