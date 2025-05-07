import { IEntity } from "../entities/Entity";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { LayoutField } from "../layout/Layout";
import DisplaySchema from "./DisplaySchema";
import { IDisplay as IDisplayBase } from "herp-types";
import { OverrideKeys } from "../utils/TypescriptHelpers";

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

    protected _schema: DisplaySchema;
    protected _values: IDisplay;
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