import { IField, IFieldOptions } from "../IFields";
import { ISchema } from "../ISchema";

export interface IFieldDocumentOptions extends IFieldOptions {
    
}


export interface IFieldDocument extends IField<IFieldDocumentOptions> {
    fieldType: "document";
    fields: ISchema;
    defaultValue?: ISchema;
}
