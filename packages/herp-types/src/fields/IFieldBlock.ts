import type { IValues } from "../general.js";
import type { IField, IFieldOptions } from "../IFields.js";
import type { ISchema } from "../ISchema.js";

export interface IFieldBlockOptions extends IFieldOptions {
    
}


export interface IFieldBlock extends IField<IFieldBlockOptions> {
    fieldType: "block";
    fields: ISchema;
    defaultValue?: IValues;
}
