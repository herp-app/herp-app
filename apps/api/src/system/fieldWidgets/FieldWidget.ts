
import type { IFieldWidget as IFieldWidgetBase, Hid } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFields } from "../fields/fields/index.js";
import type { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { IFieldWidgetType } from "./FieldWidgetType.js";
import BaseCollection from "../fields/BaseCollection.js";
import FieldWidgetSchema from "./FieldWidgetSchema.js";

export interface IFieldWidget<C extends MakeHidOptional<IValues> = MakeHidOptional<IValues>> extends OverrideKeys<IFieldWidgetBase, {
    bundle: string | Hid<"Bundle">;
    widgetType: Hid<"FieldWidgetType"> | string | IFieldWidgetType;
    forField?: Hid<"Field"> | string | IFields;
    configuration: C;
}> {}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Microservice
 * @extends {BaseCollection}
 */
export default class FieldWidget extends BaseCollection {

    declare protected _schema: FieldWidgetSchema;
    declare protected _values: IFieldWidget;
    public get values(): IFieldWidget {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly widgetType: Hid<"FieldWidgetType">;
    public readonly configuration: IFieldWidget["configuration"];
    public readonly forField: Hid<"Field">;



    constructor(values: IFieldWidget, schema: FieldWidgetSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.widgetType = this.values.widgetType ? String(this.values.widgetType) as Hid<"FieldWidgetType"> : undefined;
        this.forField = this.values.forField ? String(this.values.forField) as Hid<"Field"> : undefined;
        this.configuration = this.values.configuration;
    }


    public get schema(): FieldWidgetSchema {
        return this._schema;
    }

    getValuesSave(): IFieldWidget {
        return super.getValuesSave() as IFieldWidget;
    }
}