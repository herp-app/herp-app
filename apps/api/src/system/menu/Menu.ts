import { IEntity } from "../entities/Entity";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { IForm } from "../forms/Form";
import { IView } from "../views/View";
import MenuSchema from "./MenuSchema";

// All referable populated data structures
type ReferencedPopulated = IEntity | IView | IForm;

export interface IMenu extends IValues {
    type: "menu";
    bundle: string | ReferenceValue<"Bundle">;
    name: string;
    label: string;
    tooltip?: string;
    icon?: string;
    weight?: number;
    parents?: Array<string | ReferenceValue<"Menu"> | IMenu>;
    action: {
        link?: string | ReferenceValue | ReferencedPopulated;
        edit?: string | ReferenceValue<"Form"> | IForm;
        delete?: string | ReferenceValue | IEntity;
    };
    hiddenInLeftSidebar?: boolean;
}


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Menu
 * @extends {BaseCollection}
 */
export default class Menu extends BaseCollection {

    public readonly language: string;
    protected _schema: MenuSchema;
    protected _values: IMenu;
    public get values(): IMenu {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly tooltip?: string;
    public readonly icon?: string;
    public readonly weight: number = 0;
    public readonly parents?: Array<ReferenceValue<"Menu">>;
    public readonly action: {
        link?: ReferenceValue;
        edit?: ReferenceValue<"Form">;
        delete?: ReferenceValue;
    };
    public readonly hiddenInLeftSidebar?: boolean;


    constructor(values: IMenu, schema: MenuSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.tooltip = this.values.tooltip;
        this.icon = this.values.tooltip;
        this.weight = this.values.weight ? this.values.weight : 0;
        this.parents = this.values.parents ? this.values.parents.map(parent =>  parent instanceof ReferenceValue ? parent : new ReferenceValue(parent)) : [];
        this.action = {
            link: this.values.action?.link ? this.values.action.link instanceof ReferenceValue ? this.values.action.link : new ReferenceValue(this.values.action.link) : undefined,
            edit: this.values.action?.edit ? this.values.action.edit instanceof ReferenceValue ? this.values.action.edit : new ReferenceValue<"Form">(this.values.action.edit) : undefined,
            delete: this.values.action?.delete ? this.values.action.delete instanceof ReferenceValue ? this.values.action.delete : new ReferenceValue(this.values.action.delete) : undefined,
        };
        this.hiddenInLeftSidebar = this.values.hiddenInLeftSidebar;
    }


    public get schema(): MenuSchema {
        return this._schema;
    }

    getValuesSave(): IMenu {
        return super.getValuesSave() as IMenu;
    }
}