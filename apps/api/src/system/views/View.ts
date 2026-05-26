import type { IEntity } from "../entities/Entity.js";
import type { IViewKanban } from "./types/ViewKanban.js";
import type { IViewTable } from "./types/ViewTable.js";
import type { IView as IViewBase } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { ISchema } from "../schemas/ISchema.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import ViewSchema from "./ViewSchema.js";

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

    declare protected _schema: ViewSchema;
    declare protected _values: IView;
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