import type { LayoutField } from "../layout/Layout.js";
import type { IDashboard as IDashboardBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import DashboardSchema from "./DashboardSchema.js";

export interface IDashboard extends OverrideKeys<IDashboardBase, {
    bundle: string | Hid<"Bundle">;
    layouts?: LayoutField;
}> {}


/**
 * A saved Layout configuration hosting standalone layout elements
 * (text / display / view / embeddedLayout) without binding to any
 * entity or content record. See notes/DASHBOARD_DESIGNER_PLAN.md.
 */
export default class Dashboard extends BaseCollection {

    declare protected _schema: DashboardSchema;
    declare protected _values: IDashboard;
    public get values(): IDashboard {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly layouts: LayoutField;


    constructor(values: IDashboard, schema: DashboardSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.layouts = (this.values.layouts ?? []) as LayoutField;
    }


    public get schema(): DashboardSchema {
        return this._schema;
    }

    getValuesSave(): IDashboard {
        return super.getValuesSave() as IDashboard;
    }
}
