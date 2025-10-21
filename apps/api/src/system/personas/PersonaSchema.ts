import type { IValues } from "../fields/BaseCollection.js";
import Schema from "../schemas/Schema.js";
import Persona from "./Persona.js";
import type { IPersona } from "./Persona.js";
import _ from 'lodash';
import FieldString from "../fields/fields/FieldString.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";


/**
 * A Schema that handles translations
 *
 * @export
 * @class PersonaSchema
 * @extends {Schema}
 */
export default class PersonaSchema extends Schema {

    constructor() {
        super("Persona");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("icon", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "icon",
            label: "Icon",
        }));

        this.setField("color", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "color",
            label: "Color",
        }));

        this.setField("primaryMenu", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "primaryMenu",
            label: "Primary Menu item",
            reference: {
                type: "Menu",
            }
        }));
    }

    /**
     *  Builds an Persona instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Persona}
     * @memberof PersonaSchema
     */
    build(data: IPersona, dataBeforeUpdate?: IValues): Persona {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Persona(fieldsValues.values as IPersona, this);
    }
}