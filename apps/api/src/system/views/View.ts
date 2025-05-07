import { IEntity } from "../entities/Entity";
import BaseCollection from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { IViewKanban } from "./types/ViewKanban";
import ViewSchema from "./ViewSchema";
import { IViewTable } from "./types/ViewTable";
import { IView as IViewBase } from "herp-types";
import { OverrideKeys } from "../utils/TypescriptHelpers";
import { ISchema } from "../schemas/ISchema";

export interface IView extends OverrideKeys<IViewBase, {
    bundle: string | ReferenceValue<"Bundle">;
    entity: ReferenceValue<"Entity"> | IEntity;
    viewType: {
        table?: IViewTable;
        kanban?: IViewKanban;
    };
    filterSchema?: ISchema;
}> {}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Form
 * @extends {BaseCollection}
 */
export default class View extends BaseCollection {

    protected _schema: ViewSchema;
    protected _values: IView;
    public get values(): IView {
        return this._values;
    }


    public readonly name: IView["name"];
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: IView["label"];
    public readonly description: IView["description"];
    public readonly viewType: IView["viewType"];
    public readonly entity: ReferenceValue<"Entity">;

    constructor(values: IView, schema: ViewSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.viewType = this.values.viewType;
        this.entity = this.values.entity instanceof ReferenceValue ?  this.values.entity : new ReferenceValue(this.values.entity);
    }


    public get schema(): ViewSchema {
        return this._schema;
    }

    getValuesSave(): IView {
        return super.getValuesSave() as IView;
    }
}