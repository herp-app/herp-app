import * as _ from "lodash";
import { IValues } from "../fields/BaseCollection";
import Schema from "../schemas/Schema";
import FieldService from "../fields/FieldService";
import SystemConfigurationService from "../configurations/SystemConfigurationService";
import FieldBlock from "../fields/fields/FieldBlock";
import { tableSchema } from "./types/ViewTable";
import View, { IView } from "./View";
import FieldReference from "../fields/fields/FieldReference";
import FieldMultiple from "../fields/fields/FieldMultiple";
import { kanbanSchema } from "./types/ViewKanban";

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
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField("viewType", new FieldBlock({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "block",
            name: "viewType",
            label: "View Type",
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