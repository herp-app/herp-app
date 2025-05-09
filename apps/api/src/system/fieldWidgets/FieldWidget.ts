
import { IFieldWidget as IFieldWidgetBase } from "herp-types";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import { IFields } from "../fields/fields";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { MakeHidOptional, OverrideKeys } from "../utils/TypescriptHelpers";
import FieldWidgetSchema from "./FieldWidgetSchema";
import { IFieldWidgetType } from "./FieldWidgetType";

export interface IFieldWidget<C extends MakeHidOptional<IValues> = MakeHidOptional<IValues>> extends OverrideKeys<IFieldWidgetBase, {
    bundle: string | ReferenceValue<"Bundle">;
    widgetType: ReferenceValue<"FieldWidgetType"> | string | IFieldWidgetType;
    forField?: ReferenceValue<"Field"> | string | IFields;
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

    protected _schema: FieldWidgetSchema;
    protected _values: IFieldWidget;
    public get values(): IFieldWidget {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly widgetType: ReferenceValue<"FieldWidgetType">;
    public readonly configuration: IFieldWidget["configuration"];
    public readonly forField: ReferenceValue<"Field">;



    constructor(values: IFieldWidget, schema: FieldWidgetSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.widgetType = this.values.widgetType ? this.values.widgetType instanceof ReferenceValue ? this.values.widgetType : new ReferenceValue(this.values.widgetType) : undefined;
        this.forField = this.values.forField ? this.values.forField instanceof ReferenceValue ? this.values.forField : new ReferenceValue(this.values.forField) : undefined;
        this.configuration = this.values.configuration;
    }


    public get schema(): FieldWidgetSchema {
        return this._schema;
    }

    getValuesSave(): IFieldWidget {
        return super.getValuesSave() as IFieldWidget;
    }
}