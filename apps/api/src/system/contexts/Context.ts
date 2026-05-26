import type { IContextData as IContextDataBase, IContext as IContextBase, Hid } from "herp-types";
import type { ISchema } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import ContextSchema from "./ContextSchema.js";


export interface IContextData {
    [key: string]: {
        values: IValues;
        schema: ISchema;
    };
};


export interface IContext extends OverrideKeys<IContextBase, {
    owner: Hid<"User">;
    data: IContextData;
    createdBy: Hid<"User">;
    updatedBy: Hid<"User">;
}> {};



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Context
 * @extends {BaseCollection}
 */
export default class Context extends BaseCollection {

    declare protected _schema: ContextSchema;
    declare protected _values: IContext;
    public get values(): IContext {
        return this._values;
    }


    public readonly owner: Hid<"User">;
    public readonly data: IContext["data"];


    constructor(values: IContext, schema: ContextSchema) {
        super(values, schema);

        this.owner = String(this.values.owner ?? "") as Hid<"User">;
        this.data = this.values.data;
    }


    public get schema(): ContextSchema {
        return this._schema;
    }

    getValuesSave(): IContext {
        return super.getValuesSave() as IContext;
    }
}