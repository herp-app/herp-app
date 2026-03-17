
import type { IValues } from "../fields/BaseCollection.js";
import type { IFields } from "../fields/fields/index.js";
import type { ISchema } from "../schemas/ISchema.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";


export interface IFieldWidgetType extends IValues {
    type: "fieldWidgetType";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    description?: string;
    widgetType: "input" | "display";
    forFieldsOf: IFields["fieldType"];
    configurationSchema?: ISchema;
    exampleConfiguration?: IValues;
    multiple?: boolean;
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
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly widgetType: IFieldWidgetType["widgetType"];
    public readonly forFieldsOf: IFieldWidgetType["forFieldsOf"];
    public readonly configurationSchema: IFieldWidgetType["configurationSchema"];
    public readonly exampleConfiguration: IFieldWidgetType["exampleConfiguration"];
    public readonly multiple?: boolean;



    constructor(values: IFieldWidgetType, schema: FieldWidgetTypeSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.widgetType = this.values.widgetType;
        this.forFieldsOf = this.values.forFieldsOf;
        this.configurationSchema = this.values.configurationSchema;
        this.exampleConfiguration = this.values.exampleConfiguration;
        this.multiple = this.values.multiple;
    }


    public get schema(): FieldWidgetTypeSchema {
        return this._schema;
    }

    getValuesSave(): IFieldWidgetType {
        return super.getValuesSave() as IFieldWidgetType;
    }
}