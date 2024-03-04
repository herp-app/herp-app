import * as _ from "lodash";
import NodeTypeMeta, { INodeTypeMeta } from "./NodeTypeMeta";
import { IValues } from "../../../fields/BaseCollection";
import Schema from "../../../schemas/Schema";
import FieldString from "../../../fields/fields/FieldString";
import FieldSchema from "../../../fields/fields/FieldSchema";
import FieldKeyValue from "../../../fields/fields/FieldKeyValue";
import SystemConfigurationService from "../../../configurations/SystemConfigurationService";
import FieldService from "../../../fields/FieldService";


/**
 * A Schema that handles the meta data of a NodeType
 *
 * @export
 * @class Node
 * @extends {Schema}
 */
export default class NodeTypeMetaSchema extends Schema {

    constructor() {
        super("NodeTypeMeta");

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
            optional: true,
        }));

        this.setField("nodeType", new FieldString({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "nodeType",
            label: "Node Type",
        }));
        
        this.setField("configurationSchema", new FieldSchema({
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "schema",
            name: "configurationSchema",
            label: "Label",
            optional: true,
        }));

        this.setField("inputs",  FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "inputOutputSchema"))); 
        this.setField("outputs",  FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "inputOutputSchema"))); 
    }

    /**
     * Builds a NodeTypeMeta instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Node}
     * @memberof NodeSchema
     */
    build(data: INodeTypeMeta, dataBeforeUpdate?: IValues): NodeTypeMeta {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new NodeTypeMeta(fieldsValues.values as INodeTypeMeta);
    }
}