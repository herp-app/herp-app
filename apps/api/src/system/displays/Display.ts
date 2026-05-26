import type { IEntity } from "../entities/Entity.js";
import type { LayoutField } from "../layout/Layout.js";
import type { IDisplay as IDisplayBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import DisplaySchema from "./DisplaySchema.js";

export interface IDisplay extends OverrideKeys<IDisplayBase, {
    bundle: string | Hid<"Bundle">;
    entity: string | Hid<"Entity"> | IEntity;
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
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly entity: Hid<"Entity">;
    public readonly layouts: LayoutField;


    constructor(values: IDisplay, schema: DisplaySchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.entity = String(this.values.entity ?? "") as Hid<"Entity">;
        this.layouts = (this.values.layouts ?? []) as LayoutField;
    }


    public get schema(): DisplaySchema {
        return this._schema;
    }

    getValuesSave(): IDisplay {
        return super.getValuesSave() as IDisplay;
    }
}
