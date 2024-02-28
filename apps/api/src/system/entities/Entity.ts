import BaseCollection, { IValues } from "../fields/BaseCollection";
import EntitySchema from "./EntitySchema";
import { ISchema } from "../schemas/ISchema";
import ReferenceValue from "../fields/fields/ReferenceValue";

export interface IEntity extends IValues {
    type: "entity";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    description?: string;
    fields: {[key: string]: ReferenceValue};
}

export interface IEntityPopulated extends IValues {
    type: "entity";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    description?: string;
    fields: ISchema;
}

/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Entity
 * @extends {BaseCollection}
 */
export default class Entity extends BaseCollection {

    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly name: string;
    public readonly label: string;
    public readonly description: string;
    public readonly fields: IEntity["fields"];
    protected _schema: EntitySchema;
    protected _values: IEntity;
    public get values(): IEntity {
        return this._values;
    }

    constructor(values: IEntity, schema: EntitySchema) {
        super(values, schema);
        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name as string;
        this.label = this.values.label as string;
        this.description = this.values.description as string;
        this.fields = this.values.fields as IEntity["fields"];
    }


    public get schema(): EntitySchema {
        return this._schema;
    }

    getValuesSave(): IEntity {
        return super.getValuesSave() as IEntity;
    }
}