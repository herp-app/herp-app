import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import _ from 'lodash';
import type { IValues } from "../fields/BaseCollection.js";
import Form from "./Form.js";
import type { IForm } from "./Form.js";
import Schema from "../schemas/Schema.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldSchema from "../fields/fields/FieldSchema.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import FieldEnumeration from "../fields/fields/FieldEnumeration.js";
import { fieldDesignItems, labelPlacementItems } from "../layout/presentationItems.js";

/**
 * @file The schema of a form configuration: identity, header title, the host presentation defaults
 * (field design, label placement), entity, layouts, header actions and their order, and the
 * declared host context. Its build passes the validation options on (e.g. a build without defaults
 * for a configuration's save-back).
 */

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

        this.setField("headerTitle", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "headerTitle",
            label: "Header title",
            description: "Optional herp-expression overriding the section header title. Resolved against the form values. Falls back to the label when empty.",
            optional: true,
        }));

        // Form-level presentation defaults for every field. A slot's or placement's
        // setting wins. No defaults: unset resolves in the renderer.
        this.setField("defaultFieldDesign", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultFieldDesign",
            label: "Field design",
            description: "Default framing for every field in this form. A per-field override in the layout wins.",
            items: fieldDesignItems(),
            optional: true,
        }));

        this.setField("defaultLabelPlacement", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultLabelPlacement",
            label: "Label position",
            description: "Default label position for fields in this form; a slot or placement wins",
            items: labelPlacementItems(),
            optional: true,
        }));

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

        this.setField("actions", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Add actions to the form. Actions appear in the section header.",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: "action",
                label: "Action",
                reference: {
                    type: "Menu",
                }
            }
        }));

        // Ordered render layout for the header actions. Tokens are "save",
        // "saveBack" or a Menu hid. A missing built-in token hides that button.
        this.setField("actionLayout", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actionLayout",
            label: "Action layout",
            description: "Order and visibility of header actions (tokens: save, saveBack, or a Menu hid).",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "token",
                label: "Token",
            }
        }));

        // Extra context keys this form declares, offered in the pill picker and
        // resolved at runtime under the `hostContext` data context (filled by
        // workflows/apps). Each entry is a full field definition.
        this.setField("contextSchema", new FieldSchema({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "schema",
            name: "contextSchema",
            label: "Context schema",
            description: "Extra context keys this form publishes under `hostContext` (e.g. a `duplicate` flag for visibility rules). Filled at runtime by workflows/apps.",
            optional: true,
        }));
    }

    /**
     *  Builds an Form instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Form}
     * @memberof FormSchema
     */
    build(data: IForm, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Form {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Form(fieldsValues.values as IForm, this);
    }
}