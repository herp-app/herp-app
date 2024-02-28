import * as _ from "lodash";
import Form, { IForm } from "./Form";

import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import FieldString from "../fields/fields/FieldString";
import FieldReference from "../fields/fields/FieldReference";
import FieldService from "../fields/FieldService";
import SystemConfigurationService from "../configurations/SystemConfigurationService";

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
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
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