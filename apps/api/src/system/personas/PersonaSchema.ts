import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import Schema from "../schemas/Schema.js";
import Persona from "./Persona.js";
import type { IPersona } from "./Persona.js";
import _ from 'lodash';
import FieldNumber from "../fields/fields/FieldNumber.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";

/**
 * @file The schema of a persona configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */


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
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "persona" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("icon", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "icon")));

        this.setField("color", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "color")));

        this.setField("weight", new FieldNumber({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "weight",
            label: "Weight",
            defaultValue: 0,
            optional: true,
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
    build(data: IPersona, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Persona {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Persona(fieldsValues.values as IPersona, this);
    }
}