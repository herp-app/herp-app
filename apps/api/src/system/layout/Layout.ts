import type { ILayout as ILayoutBase, Hid } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { IFieldWidget, ILayoutRegion, ILayoutSidebarRail, ILayoutConfiguration as ILayoutConfigurationBase, LabelPlacement } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import LayoutSchema from "./LayoutSchema.js";

/**
 * @file The layout document (`Layout`, a BaseCollection over the region tree and the sidebar rail) and the api-side
 * layout configuration shape hosts (forms, displays, dashboards) carry in their `layouts` field.
 */

/** A placement's widget as the api holds it: a FieldWidget hid, or the populated widget. */
type SlotWidgetValue = string | Hid<"FieldWidget"> | IFieldWidget | null;

export interface ILayout extends IValues {
    type: "layout";
    bundle: string | Hid<"Bundle">;
    name: string;
    label: string;
    root: ILayoutRegion;
    /** The layout's sidebar rail (sections as slots); unset = no rail. */
    sidebarRail?: ILayoutSidebarRail;
}

export interface ILayoutConfiguration extends OverrideKeys<ILayoutConfigurationBase, {
    layout: string | Hid<"Layout"> | ILayout;
    for?: string | Hid<"Layout"> | ILayout;
    slots: Array<{
        slotId: string;
        element: string | Hid<"Layout">;
        widget?: SlotWidgetValue;
        /** Read widget of the placement (display hosts render `displayWidget ?? widget`). */
        displayWidget?: SlotWidgetValue;
        labelPlacement?: LabelPlacement | null;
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
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly root: ILayoutRegion;

    constructor(values: ILayout, schema: LayoutSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.root = this.values.root;
    }

    public get schema(): LayoutSchema {
        return this._schema;
    }

    cloneValues(): ILayout {
        return super.cloneValues() as ILayout;
    }
}
