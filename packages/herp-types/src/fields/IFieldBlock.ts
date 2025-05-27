import { IValues } from "../general";
import { IField, IFieldOptions } from "../IFields";
import { ISchema } from "../ISchema";

export interface IFieldBlockOptions extends IFieldOptions {
    
}


export interface IFieldBlock extends IField<IFieldBlockOptions> {
    fieldType: "block";
    fields: ISchema;
    defaultValue?: IValues;
}
