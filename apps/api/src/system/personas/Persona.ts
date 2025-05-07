import { IPersona as IPersonaBase } from "herp-types";
import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { IMenu } from "../menu/Menu";
import PersonaSchema from "./PersonaSchema";
import { OverrideKeys } from "../utils/TypescriptHelpers";

// All referable populated data structures
export interface IPersona extends OverrideKeys<IPersonaBase, {
    bundle: string | ReferenceValue<"Bundle">;
    primaryMenu: string | ReferenceValue<"Menu"> | IMenu;
}> {}



/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Persona
 * @extends {BaseCollection}
 */
export default class Persona extends BaseCollection {

    public readonly language: string;
    protected _schema: PersonaSchema;
    protected _values: IPersona;
    public get values(): IPersona {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: ReferenceValue<"Bundle">;
    public readonly label: string;
    public readonly icon: string;
    public readonly primaryMenu: ReferenceValue<"Menu">;


    constructor(values: IPersona, schema: PersonaSchema) {
        super(values, schema);

        this.bundle = this.values.bundle instanceof ReferenceValue ? this.values.bundle : new ReferenceValue(this.values.bundle);
        this.name = this.values.name;
        this.label = this.values.label;
        this.icon = this.values.tooltip;
        this.primaryMenu = this.values.primaryMenu ? this.values.primaryMenu instanceof ReferenceValue ? this.values.primaryMenu : new ReferenceValue(this.values.primaryMenu) : undefined;
    }


    public get schema(): PersonaSchema {
        return this._schema;
    }

    getValuesSave(): IPersona {
        return super.getValuesSave() as IPersona;
    }
}