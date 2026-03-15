import type { IForm as IFormBase } from "herp-types";
import type { IEntity } from "../entities/Entity.js";
import type { Layout2Field } from "../layout2/Layout2.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import FormSchema from "./FormSchema.js";


export interface IForm extends OverrideKeys<IFormBase, {
    bundle: string | ReferenceValue<"Bundle">;
    entity: string | ReferenceValue<"Entity"> | IEntity;
    layouts2?: Layout2Field;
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
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly entity: ReferenceValue<"Entity">;
    public readonly layouts2: Layout2Field;


    constructor(values: IForm, schema: FormSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.entity = (this.values.entity instanceof ReferenceValue) ? this.values.entity : new ReferenceValue(this.values.entity);
        this.layouts2 = (this.values.layouts2 ?? []) as Layout2Field;
    }


    public get schema(): FormSchema {
        return this._schema;
    }

    getValuesSave(): IForm {
        return super.getValuesSave() as IForm;
    }
}