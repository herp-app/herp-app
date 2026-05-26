import type { IMenu as IMenuBase, Hid } from "herp-types";
import type { IEntity } from "../entities/Entity.js";
import type { IForm } from "../forms/Form.js";
import type { IView } from "../views/View.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import MenuSchema from "./MenuSchema.js";
import type { IDisplay } from "../displays/Display.js";

// All referable populated data structures
type ReferencedPopulated = IEntity | IView | IForm;

export interface IMenu extends OverrideKeys<IMenuBase, {
    bundle: string | Hid<"Bundle">;
    parent?: string | Hid<"Menu"> | IMenu;
    action: {
        link?: string | Hid | ReferencedPopulated;
        edit?: string | Hid<"Form"> | IForm;
        delete?: string | Hid | IEntity;
        display?: string | Hid | IDisplay;
    };
}> {}



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Menu
 * @extends {BaseCollection}
 */
export default class Menu extends BaseCollection {

    public readonly language: string;
    declare protected _schema: MenuSchema;
    declare protected _values: IMenu;
    public get values(): IMenu {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly tooltip?: string;
    public readonly icon?: string;
    public readonly weight: number = 0;
    public readonly parent?: Hid<"Menu">;
    public readonly action: {
        link?: Hid;
        edit?: Hid<"Form">;
        delete?: Hid;
        display?: Hid;
    };
    public readonly hiddenInLeftSidebar?: boolean;


    constructor(values: IMenu, schema: MenuSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.tooltip = this.values.tooltip;
        this.icon = this.values.tooltip;
        this.weight = this.values.weight ? this.values.weight : 0;
        this.parent = this.values.parent ? String(this.values.parent) as Hid<"Menu"> : undefined;
        this.action = {
            link: this.values.action?.link ? String(this.values.action.link) as Hid : undefined,
            edit: this.values.action?.edit ? String(this.values.action.edit) as Hid<"Form"> : undefined,
            delete: this.values.action?.delete ? String(this.values.action.delete) as Hid : undefined,
            display: this.values.action?.display ? String(this.values.action.display) as Hid : undefined,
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