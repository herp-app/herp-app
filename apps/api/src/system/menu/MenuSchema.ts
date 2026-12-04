import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IMenu } from "./Menu.js";
import Schema from "../schemas/Schema.js";
import Menu from "./Menu.js";
import _ from 'lodash';
import FieldString from "../fields/fields/FieldString.js";
import FieldNumber from "../fields/fields/FieldNumber.js";
import FieldBoolean from "../fields/fields/FieldBoolean.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldBlock from "../fields/fields/FieldBlock.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of a menu configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the menu belongs to, and a document of the core holds no such key. A load keeps the key, and an
 * update never changes a stored value.
 */

/**
 * A Schema that handles translations
 *
 * @export
 * @class MenuSchema
 * @extends {Schema}
 */
export default class MenuSchema extends Schema {

    constructor() {
        super("Menu", {generateHid: true}); // Subdocument action needs _hid to identify action in system.

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));

        this.setField("tabLabel", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "tabLabel",
            label: "Tab Label",
            description: "Optional label for the tab. Supports data input expressions. Falls back to the menu label if empty.",
            optional: true,
        }));

        this.setField("tooltip", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "tooltip",
            label: "Tooltip",
            description: "Text appears in the user interface when hovering over this menu item",
            optional: true,
        }));

        this.setField("icon", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "icon")));

        this.setField("weight", new FieldNumber({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "weight",
            label: "Weight",
            defaultValue: 0,
            optional: true,
        }));

        this.setField("parent", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "parent",
            label: "Parent menu item",
            optional: true,
            reference: {
                type: "Menu",
            }
        }));

        this.setField("hiddenInLeftSidebar", new FieldBoolean({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "hiddenInLeftSidebar",
            label: "Hidden",
            description: "The component is hidden.",
            optional: true,
        }));

        this.setField("action", new FieldBlock({
            _hid: "Field__block.619f681c87672b759323153f",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "block",
            name: "uiAction",
            label: "UI Actions that can be performed in the frontend",
            fields: {
                link: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "referenceMultiple",
                    name: "link",
                    label: "Link",
                    description: "The component to load when perform this action",
                    defaultInputWidget: "FieldWidget.6920eef100000000000000a2",
                    references: [
                        { type: "Entity", },
                        { type: "Form", },
                        { type: "View", },
                        { type: "Dashboard", },
                    ]
                },
                edit: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "reference",
                    name: "edit",
                    label: "Edit",
                    description: "This menu leads to an edit form",
                    reference: { 
                        type: "Form", 
                    },
                },
                display: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "reference",
                    name: "display",
                    label: "Display",
                    description: "This menu leads to display content",
                    reference: { 
                        type: "Display", 
                    },
                },
                custom: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    name: "custom",
                    label: "Custom Integration",
                    description: "A custom identifier for",
                },
                delete: {
                    type: "field",
                    fieldType: "referenceMultiple",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "delete",
                    label: "Delete",
                    description: "Selected Entity can be deleted.",
                    references: [
                        { type: "Entity", },
                    ]
                },
                workflow: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "document",
                    name: "workflow",
                    label: "Workflow trigger",
                    description: "Renders a button that starts the workflow through one of its menu triggers",
                    fields: {
                        workflow: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: "reference",
                            name: "workflow",
                            label: "Workflow",
                            reference: { type: "Workflow" },
                        },
                        trigger: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: "string",
                            name: "trigger",
                            label: "Trigger key",
                            optional: true,
                            description: "Key of the menu trigger node; empty while the workflow has exactly one",
                        },
                    },
                },
            }
        }, { generateHid: true }));

        // Pre-fill the create-form opened by a `link` action. Lives on the menu
        // (the action block is exclusive-or, so prefill can't sit beside link).
        // `source` is a herp-expression resolved against the data context at
        // click time (e.g. "{{contentId}}" → the open record's hid).
        this.setField("prefill", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "prefill",
            label: "Prefill",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "items",
                label: "Prefill",
                fields: {
                    field: { type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", name: "field", label: "Target field" },
                    source: { type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", name: "source", label: "Source" },
                },
            },
        }));
    }

    /**
     *  Builds an Menu instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Menu}
     * @memberof MenuSchema
     */
    build(data: IMenu, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Menu {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Menu(fieldsValues.values as IMenu, this);
    }
}