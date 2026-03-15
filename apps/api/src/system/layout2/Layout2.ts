import type { ILayout2 as ILayout2Base } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { ILayout2Region, ILayout2Configuration as ILayout2ConfigurationBase } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import Layout2Schema from "./Layout2Schema.js";

export interface ILayout2 extends IValues {
    type: "layout2";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    root: ILayout2Region;
}

export interface ILayout2Configuration extends OverrideKeys<ILayout2ConfigurationBase, {
    layout: string | ReferenceValue<"Layout2"> | ILayout2;
    for?: string | ReferenceValue<"Layout2"> | ILayout2;
    slots: Array<{
        slotId: string;
        element: string | ReferenceValue<"Layout2">;
        widget?: any;
    }>
}> {}

export type Layout2Field = Array<ILayout2Configuration>;


/**
 * An entity that contains data and the schema for layout2
 *
 * @export
 * @class Layout2
 * @extends {BaseCollection}
 */
export default class Layout2 extends BaseCollection {

    declare protected _schema: Layout2Schema;
    declare protected _values: ILayout2;

    public get values(): ILayout2 {
        return this._values;
    }

    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly root: ILayout2Region;

    constructor(values: ILayout2, schema: Layout2Schema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.root = this.values.root;
    }

    public get schema(): Layout2Schema {
        return this._schema;
    }

    getValuesSave(): ILayout2 {
        return super.getValuesSave() as ILayout2;
    }
}
