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
import FieldMultiple from "../fields/fields/FieldMultiple.js";

/**
 * A Schema that handles translations
 *
 * @export
 * @class MenuSchema
 * @extends {Schema}
 */
export default class MenuSchema extends Schema {

    constructor() {
        super("Menu");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));

        this.setField("tooltip", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "tooltip",
            label: "Tooltip",
            description: "Text appears in the user interface when hovering over this menu item",
            optional: true,
        }));

        this.setField("icon", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "icon",
            label: "Icon",
            optional: true,
        }));

        this.setField("weight", new FieldNumber({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "weight",
            label: "Weight",
            defaultValue: 0,
            optional: true,
        }));

        this.setField("parents", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "parents",
            label: "Parents menu item",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: "parent",
                label: "Parent menu item",
                optional: true,
                reference: {
                    type: "Menu",
                }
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
                    references: [
                        { type: "Entity", },
                        { type: "Form", },
                        { type: "View", },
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
                delete: {
                    type: "field",
                    fieldType: "referenceMultiple",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: "delete",
                    label: "Delete something context based.",
                    references: [
                        { type: "Entity", },
                    ]
                },
            }
        }));
    }

    /**
     *  Builds an Menu instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Menu}
     * @memberof MenuSchema
     */
    build(data: IMenu, dataBeforeUpdate?: IValues): Menu {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Menu(fieldsValues.values as IMenu, this);
    }
}