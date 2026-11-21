import type { IEntity } from "../entities/Entity.js";
import type { IViewKanban } from "./types/ViewKanban.js";
import type { IViewTable } from "./types/ViewTable.js";
import type { IViewCardList } from "./types/ViewCardList.js";
import type { IViewListDetail } from "./types/ViewListDetail.js";
import type { IView as IViewBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import type { ISchema } from "../schemas/ISchema.js";
import BaseCollection from "../fields/BaseCollection.js";
import ViewSchema from "./ViewSchema.js";

/**
 * @file The view configuration record: label, entity, the view type (table, kanban, card list or
 * list + detail with its settings), default filter, sort and limit, and the actions.
 */

export interface IView extends OverrideKeys<IViewBase, {
    bundle: string | Hid<"Bundle">;
    entity: Hid<"Entity"> | IEntity;
    viewType: {
        table?: IViewTable;
        kanban?: IViewKanban;
        cardList?: IViewCardList;
        listDetail?: IViewListDetail;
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
    public readonly bundle: Hid<"Bundle">;
    public readonly label: IView["label"];
    public readonly description: IView["description"];
    public readonly viewType: IView["viewType"];
    public readonly entity: Hid<"Entity">;

    constructor(values: IView, schema: ViewSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.viewType = this.values.viewType;
        this.entity = String(this.values.entity ?? "") as Hid<"Entity">;
    }


    public get schema(): ViewSchema {
        return this._schema;
    }

    cloneValues(): IView {
        return super.cloneValues() as IView;
    }
}