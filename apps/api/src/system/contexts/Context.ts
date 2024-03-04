import { IEntity } from "../entities/Entity";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { ISchema } from "../schemas/ISchema";
import ContextSchema from "./ContextSchema";


export interface IContext extends IValues {
    owner: ReferenceValue<"User">;
    root?: boolean;
    data: {
        [key: string]: {
            values: IValues;
            schema: ISchema;
        };
    };
    createdBy: ReferenceValue<"User">;
    createdAt: Date;
    updatedBy: ReferenceValue<"User">;
    updatedAt: Date;
}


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