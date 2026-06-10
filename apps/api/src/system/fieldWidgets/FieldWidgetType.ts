
import type { IValues } from "../fields/BaseCollection.js";
import type { IFields } from "../fields/fields/index.js";
import type { ISchema } from "../schemas/ISchema.js";
import type { Hid } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";


export interface IFieldWidgetType extends IValues {
    type: "fieldWidgetType";
    bundle: string | Hid<"Bundle">;
    name: string;
    label: string;
    description?: string;
    widgetType: "input" | "display";
    forFieldsOf: IFields["fieldType"];
    configurationSchema?: ISchema;
    exampleConfiguration?: IValues;
    multiple?: boolean;
    /** When true the widget is reserved for system use and hidden from the
     *  user-facing widget chooser (still renderable when wired explicitly). */
    systemOnly?: boolean;
}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Microservice
 * @extends {BaseCollection}
 */
export default class FieldWidgetType extends BaseCollection {

    declare protected _schema: FieldWidgetTypeSchema;
    declare protected _values: IFieldWidgetType;
    public get values(): IFieldWidgetType {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly widgetType: IFieldWidgetType["widgetType"];
    public readonly forFieldsOf: IFieldWidgetType["forFieldsOf"];
    public readonly configurationSchema: IFieldWidgetType["configurationSchema"];
    public readonly exampleConfiguration: IFieldWidgetType["exampleConfiguration"];
    public readonly multiple?: boolean;
    public readonly systemOnly?: boolean;



    constructor(values: IFieldWidgetType, schema: FieldWidgetTypeSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.widgetType = this.values.widgetType;
        this.forFieldsOf = this.values.forFieldsOf;
        this.configurationSchema = this.values.configurationSchema;
        this.exampleConfiguration = this.values.exampleConfiguration;
        this.multiple = this.values.multiple;
        this.systemOnly = this.values.systemOnly;
    }


    public get schema(): FieldWidgetTypeSchema {
        return this._schema;
    }

    cloneValues(): IFieldWidgetType {
        return super.cloneValues() as IFieldWidgetType;
    }
}