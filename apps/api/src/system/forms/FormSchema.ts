import _ from 'lodash';
import type { IValues } from "../fields/BaseCollection.js";
import Form from "./Form.js";
import type { IForm } from "./Form.js";
import Schema from "../schemas/Schema.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";

/**
 * A Schema that handles Forms
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class FormSchema extends Schema {

    constructor() {
        super("Form");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "form" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));
        
        this.setField("entity", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "entity",
            label: "Entity",
            description: "The entity fields displayed with this form",
            reference: {
                type: "Entity",
            }
        }));

        // loading a configuration like a yml to build schema
        this.setField("layouts", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "layouts")));
        // Per-host-form widget overrides (flat list keyed by field-hid).
        // See `notes/WIDGET_OVERRIDES_MIGRATION.md`.
        this.setField("widgetOverrides", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "widgetOverrides")));
    }

    /**
     *  Builds an Form instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Form}
     * @memberof FormSchema
     */
    build(data: IForm, dataBeforeUpdate?: IValues): Form {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Form(fieldsValues.values as IForm, this);
    }
}