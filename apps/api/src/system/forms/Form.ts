import type { IForm as IFormBase, Hid } from "herp-types";
import type { IEntity } from "../entities/Entity.js";
import type { LayoutField } from "../layout/Layout.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import FormSchema from "./FormSchema.js";


export interface IForm extends OverrideKeys<IFormBase, {
    bundle: string | Hid<"Bundle">;
    entity: string | Hid<"Entity"> | IEntity;
    layouts?: LayoutField;
}> {}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Form
 * @extends {BaseCollection}
 */
export default class Form extends BaseCollection {

    declare protected _schema: FormSchema;
    declare protected _values: IForm;
    public get values(): IForm {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly entity: Hid<"Entity">;
    public readonly layouts: LayoutField;


    constructor(values: IForm, schema: FormSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.entity = String(this.values.entity ?? "") as Hid<"Entity">;
        this.layouts = (this.values.layouts ?? []) as LayoutField;
    }


    public get schema(): FormSchema {
        return this._schema;
    }

    getValuesSave(): IForm {
        return super.getValuesSave() as IForm;
    }
}