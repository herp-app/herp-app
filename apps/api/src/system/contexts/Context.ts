import { IContextData as IContextDataBase, IContext as IContextBase } from "herp-types";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import ContextSchema from "./ContextSchema";
import { OverrideKeys } from "../utils/TypescriptHelpers";
import { ISchema } from "../schemas/ISchema";


export interface IContextData {
    [key: string]: {
        values: IValues;
        schema: ISchema;
    };
};


export interface IContext extends OverrideKeys<IContextBase, {
    owner: ReferenceValue<"User">;
    data: IContextData;
    createdBy: ReferenceValue<"User">;
    updatedBy: ReferenceValue<"User">;
}> {};



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Context
 * @extends {BaseCollection}
 */
export default class Context extends BaseCollection {

    protected _schema: ContextSchema;
    protected _values: IContext;
    public get values(): IContext {
        return this._values;
    }


    public readonly owner: ReferenceValue<"User">;
    public readonly data: IContext["data"];


    constructor(values: IContext, schema: ContextSchema) {
        super(values, schema);

        this.owner = this.values.owner;
        this.data = this.values.data;
    }


    public get schema(): ContextSchema {
        return this._schema;
    }

    getValuesSave(): IContext {
        return super.getValuesSave() as IContext;
    }
}