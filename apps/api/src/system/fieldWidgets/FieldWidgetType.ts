
import type { IValues } from "../fields/BaseCollection.js";
import type { IFields } from "../fields/fields/index.js";
import type { ISchema } from "../schemas/ISchema.js";
import type { Hid, IFieldWidgetTypeSource } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";
import { withSharedOptions } from "./widgetTypes/sharedOptions.js";


export type WidgetFrame = "card" | "fieldset" | "none";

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
    /** Set on app-provided widget types (configuration documents): where the ESM bundle
     *  comes from. Core widget types are code in the web app and carry no source. */
    source?: IFieldWidgetTypeSource;
    /**
     * The frame the web draws around an app-provided input widget: `card` (label, description
     * and a card, the document look), `fieldset` (the outlined fieldset composite inputs use) or
     * `none`. Without it: `card` for document fields, else `fieldset`. A widget instance may
     * override it (`configuration.frame`, injected into every app type's configuration schema).
     */
    frame?: WidgetFrame;
}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class App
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
    public readonly source?: IFieldWidgetTypeSource;

    /** True for widget types loaded from configuration (app-provided), false for code types. */
    public get isConfigured(): boolean {
        return this.source !== undefined;
    }

    /**
     * The configuration schema an instance is authored and validated against: the stored one,
     * and for an app-provided type the shared options (`hideLabel`, `frame`; `displayLabel`)
     * merged in — at read time, so the document an app ships is never rewritten with them.
     */
    public get effectiveConfigurationSchema(): ISchema | undefined {
        return this.isConfigured ? withSharedOptions(this.widgetType, this.configurationSchema) : this.configurationSchema;
    }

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
        this.source = this.values.source;
    }


    public get schema(): FieldWidgetTypeSchema {
        return this._schema;
    }

    cloneValues(): IFieldWidgetType {
        return super.cloneValues() as IFieldWidgetType;
    }
}