import type { ILayoutConfiguration as ILayoutConfigurationBase } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import LayoutSchema from "./LayoutSchema.js";

export interface ILayoutStyles {
    marginTop?: string;
    marginBottom?: string;
}

type GridSizes = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export interface ILayout extends IValues {
    type: "layout";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    rows: Array<{
        style?: ILayoutStyles;
        component?: {
            tabs?: {
                label: string;
                tabItems: Array<string>;
            }
        }
        columns: Array<{
            size?: GridSizes,
            component?: {
                fieldset?: {
                    label: string;
                    collapsed?: boolean;
                }
            },
            content: {
                region?: {
                    name: string;
                },
                rows?: ILayout['rows'];
            }
            style?: ILayoutStyles;
        }>;
    }>;
}

export interface ILayoutConfiguration extends OverrideKeys<ILayoutConfigurationBase, {
    layout: string | ReferenceValue<"Layout"> | ILayout;
    for?: string | ReferenceValue<"Layout"> | ILayout; // detects if the layout is for a sub element with the filled hid of the element here
    elements: Array<{
        element: string | ReferenceValue<"Layout">;
        region: string;
        size?: GridSizes;
    }>
}> {}

export type LayoutField = Array<ILayoutConfiguration>;


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Layout
 * @extends {BaseCollection}
 */
export default class Layout extends BaseCollection {

    public readonly language: string;
    
    declare protected _schema: LayoutSchema;
    declare protected _values: ILayout;
    public get values(): ILayout {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly rows: ILayout["rows"];


    constructor(values: ILayout, schema: LayoutSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.rows = this.values.rows;
}


    public get schema(): LayoutSchema {
        return this._schema;
    }

    getValuesSave(): ILayout {
        return super.getValuesSave() as ILayout;
    }
}