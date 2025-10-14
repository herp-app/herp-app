import { IValues } from "../general.js";
import { IField, IFieldOptions } from "../IFields.js";
import { ISchema } from "../ISchema.js";

export interface IFieldBlockOptions extends IFieldOptions {
    
}


export interface IFieldBlock extends IField<IFieldBlockOptions> {
    fieldType: "block";
    fields: ISchema;
    defaultValue?: IValues;
}
