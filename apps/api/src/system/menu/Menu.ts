import type { IMenu as IMenuBase } from "herp-types";
import type { IEntity } from "../entities/Entity.js";
import type { IForm } from "../forms/Form.js";
import type { IView } from "../views/View.js";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import MenuSchema from "./MenuSchema.js";
import type { IDisplay } from "../displays/Display.js";

// All referable populated data structures
type ReferencedPopulated = IEntity | IView | IForm;

export interface IMenu extends OverrideKeys<IMenuBase, {
    bundle: string | ReferenceValue<"Bundle">;
    parent?: string | ReferenceValue<"Menu"> | IMenu;
    action: {
        link?: string | ReferenceValue | ReferencedPopulated;
        edit?: string | ReferenceValue<"Form"> | IForm;
        delete?: string | ReferenceValue | IEntity;
        display?: string | ReferenceValue | IDisplay;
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
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly tooltip?: string;
    public readonly icon?: string;
    public readonly weight: number = 0;
    public readonly parent?: ReferenceValue<"Menu">;
    public readonly action: {
        link?: ReferenceValue;
        edit?: ReferenceValue<"Form">;
        delete?: ReferenceValue;
        display?: ReferenceValue;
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
        this.parent = this.values.parent ? (this.values.parent instanceof ReferenceValue ? this.values.parent : new ReferenceValue(this.values.parent)) : undefined;
        this.action = {
            link: this.values.action?.link ? this.values.action.link instanceof ReferenceValue ? this.values.action.link : new ReferenceValue(this.values.action.link) : undefined,
            edit: this.values.action?.edit ? this.values.action.edit instanceof ReferenceValue ? this.values.action.edit : new ReferenceValue<"Form">(this.values.action.edit) : undefined,
            delete: this.values.action?.delete ? this.values.action.delete instanceof ReferenceValue ? this.values.action.delete : new ReferenceValue(this.values.action.delete) : undefined,
            display: this.values.action?.display ? this.values.action.display instanceof ReferenceValue ? this.values.action.display : new ReferenceValue(this.values.action.display) : undefined,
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