import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IDisplay } from "./Display.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Schema from "../schemas/Schema.js";
import Display from "./Display.js";
import _ from 'lodash';
import FieldReference from "../fields/fields/FieldReference.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldEnumeration from "../fields/fields/FieldEnumeration.js";
import FieldSchema from "../fields/fields/FieldSchema.js";
import FieldService from "../fields/FieldService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import FieldBoolean from "../fields/fields/FieldBoolean.js";
import { fieldDesignItems, labelPlacementItems } from "../layout/presentationItems.js";

/**
 * @file The schema of a Display config document: its identity, header title, the host presentation
 * defaults (field design, label placement, hiding empty fields), entity, layouts, actions (section
 * header, and each timeline entry the display renders) and context schema. Its build passes the
 * validation options on (e.g. a build without defaults for a configuration's save-back).
 */

/**
 * A Schema that handles Displays
 *
 * @export
 * @class DisplaySchema
 * @extends {Schema}
 */
export default class DisplaySchema extends Schema {

    constructor() {
        super("Display");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "display" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("headerTitle", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "headerTitle",
            label: "Header title",
            description: "Optional herp-expression overriding the section header title. Resolved against the content values. Falls back to the label when empty.",
            optional: true,
        }));

        // Display-level default field-design (box) for every field. Reaches each
        // FieldDisplay through the field presentation cascade; a slot's or placement's
        // `fieldDesign` overrides it. Optional: unset resolves to "box when labelled".
        this.setField("defaultFieldDesign", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultFieldDesign",
            label: "Field design",
            description: "Default framing for every field in this display. A per-field override in the layout wins.",
            items: fieldDesignItems(),
            optional: true,
        }));

        // Display-level default label placement. A slot, placement or widget
        // setting wins; unset falls back to the system default (top).
        this.setField("defaultLabelPlacement", new FieldEnumeration({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultLabelPlacement",
            label: "Label position",
            description: "Default label position for fields in this display; a slot or placement wins",
            items: labelPlacementItems(),
            optional: true,
        }));

        // Opt-in: hide empty fields in read mode. No default — absent means false
        // (a default would make boot rewrite every display yml).
        this.setField("hideEmptyFields", new FieldBoolean({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "hideEmptyFields",
            label: "Hide empty fields",
            description: "Hide fields without a value in read mode; the person can show them again",
            optional: true,
        }));

        this.setField("entity", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "entity",
            label: "Entity",
            description: "The entity fields displayed with this display",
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
            description: "Add actions to the display. Actions appear in the section header and act on the shown record; when the display renders timeline entries, they also appear on each entry and act on that entry's record.",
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

        // Extra context keys this display declares, offered in the pill picker
        // and resolved at runtime under the `hostContext` data context (filled
        // by workflows/apps). Each entry is a full field definition.
        this.setField("contextSchema", new FieldSchema({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "schema",
            name: "contextSchema",
            label: "Context schema",
            description: "Extra context keys this display publishes under `hostContext` (e.g. a flag for visibility rules). Filled at runtime by workflows/apps.",
            optional: true,
        }));
    }

    /**
     *  Builds an Display instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Display}
     * @memberof DisplaySchema
     */
    build(data: IDisplay, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Display {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Display(fieldsValues.values as IDisplay, this);
    }
}