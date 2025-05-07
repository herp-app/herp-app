import { IForm as IFormBase } from "herp-types";
import { IEntity } from "../entities/Entity";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { LayoutField } from "../layout/Layout";
import FormSchema from "./FormSchema";
import { OverrideKeys } from "../utils/TypescriptHelpers";


export interface IForm extends OverrideKeys<IFormBase, {
    bundle: string | ReferenceValue<"Bundle">;
    entity: string | ReferenceValue<"Entity"> | IEntity;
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

    protected _schema: FormSchema;
    protected _values: IForm;
    public get values(): IForm {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly entity: ReferenceValue<"Entity">;
    public readonly layouts: LayoutField;


    constructor(values: IForm, schema: FormSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.entity = (this.values.entity instanceof ReferenceValue) ? this.values.entity : new ReferenceValue(this.values.entity);
        this.layouts = this.values.layouts ? this.values.layouts : [];
    }


    public get schema(): FormSchema {
        return this._schema;
    }

    getValuesSave(): IForm {
        return super.getValuesSave() as IForm;
    }
}