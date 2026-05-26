import type { ILayout as ILayoutBase } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { ILayoutRegion, ILayoutConfiguration as ILayoutConfigurationBase } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import LayoutSchema from "./LayoutSchema.js";

export interface ILayout extends IValues {
    type: "layout";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    root: ILayoutRegion;
}

export interface ILayoutConfiguration extends OverrideKeys<ILayoutConfigurationBase, {
    layout: string | ReferenceValue<"Layout"> | ILayout;
    for?: string | ReferenceValue<"Layout"> | ILayout;
    slots: Array<{
        slotId: string;
        element: string | ReferenceValue<"Layout">;
        widget?: any;
    }>
}> {}

export type LayoutField = Array<ILayoutConfiguration>;


/**
 * An entity that contains data and the schema for layout
 *
 * @export
 * @class Layout
 * @extends {BaseCollection}
 */
export default class Layout extends BaseCollection {

    declare protected _schema: LayoutSchema;
    declare protected _values: ILayout;

    public get values(): ILayout {
        return this._values;
    }

    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly root: ILayoutRegion;

    constructor(values: ILayout, schema: LayoutSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.root = this.values.root;
    }

    public get schema(): LayoutSchema {
        return this._schema;
    }

    getValuesSave(): ILayout {
        return super.getValuesSave() as ILayout;
    }
}
