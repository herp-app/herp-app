import type { IEntity } from "../entities/Entity.js";
import type { LayoutField } from "../layout/Layout.js";
import type { IDisplay as IDisplayBase } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import DisplaySchema from "./DisplaySchema.js";

export interface IDisplay extends OverrideKeys<IDisplayBase, {
    bundle: string | ReferenceValue<"Bundle">;
    entity: string | ReferenceValue<"Entity"> | IEntity;
    layouts?: LayoutField;
}> {}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Display
 * @extends {BaseCollection}
 */
export default class Display extends BaseCollection {

    declare protected _schema: DisplaySchema;
    declare protected _values: IDisplay;
    public get values(): IDisplay {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly entity: ReferenceValue<"Entity">;
    public readonly layouts: LayoutField;


    constructor(values: IDisplay, schema: DisplaySchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.entity = (this.values.entity instanceof ReferenceValue) ? this.values.entity : new ReferenceValue(this.values.entity);
        this.layouts = this.values.layouts ? this.values.layouts : [];
    }


    public get schema(): DisplaySchema {
        return this._schema;
    }

    getValuesSave(): IDisplay {
        return super.getValuesSave() as IDisplay;
    }
}