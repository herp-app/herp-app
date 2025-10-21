import type { ISchema } from "../schemas/ISchema.js";
import type { IEntity as IEntityBase } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import EntitySchema from "./EntitySchema.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";

export interface IEntity extends OverrideKeys<IEntityBase, {
    bundle: string | ReferenceValue<"Bundle">;
    fields: {[key: string]: ReferenceValue};
}> {}

export interface IEntityPopulated extends OverrideKeys<IEntityBase, {
    bundle: string | ReferenceValue<"Bundle">;
    fields: ISchema;
}> {}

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
    declare protected _schema: EntitySchema;
    declare protected _values: IEntity;
    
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