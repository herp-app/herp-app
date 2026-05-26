import type { IValues } from "../fields/BaseCollection.js";
import type { IView } from "./View.js";
import _ from 'lodash';
import Schema from "../schemas/Schema.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldBlock from "../fields/fields/FieldBlock.js";
import { tableSchema } from "./types/ViewTable.js";
import View from "./View.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import { kanbanSchema } from "./types/ViewKanban.js";
import { getFieldInstance } from "../fields/fields/index.js";

/**
 * A Schema that handles Views
 *
 * @export
 * @class FormSchema
 * @extends {Schema}
 */
export default class ViewSchema extends Schema {

    constructor() {
        super("View");

        // FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle"))
        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "view" } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("viewType", new FieldBlock({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "block",
            name: "viewType",
            label: "View Type",
            // The designer creates a view first and only picks the
            // viewType (table / kanban) afterwards via the tile chooser,
            // so a freshly created view rides with an empty `{}` until
            // the user makes a pick. Marking the block optional lets
            // that empty shape round-trip through the schema validator.
            optional: true,
            fields: {
                table: tableSchema,
                kanban: kanbanSchema,
            }
        }));

        this.setField("entity", new FieldReference({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "entity",
            label: "Entity",
            reference: {
                type: "Entity",
            }
        }));

        this.setField("actions", new FieldMultiple({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Add actions to the view. Actions will appear in the section header.",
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
    }

    /**
     *  Builds a View instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {View}
     * @memberof ViewSchema
     */
    build(data: IView, dataBeforeUpdate?: IValues): View {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new View(fieldsValues.values as IView, this);
    }
}