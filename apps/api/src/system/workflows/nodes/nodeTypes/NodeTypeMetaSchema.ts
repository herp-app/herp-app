import type { INodeTypeMeta } from "./NodeTypeMeta.js";
import type { IValues } from "../../../fields/BaseCollection.js";
import _ from 'lodash';
import NodeTypeMeta from "./NodeTypeMeta.js";
import Schema from "../../../schemas/Schema.js";
import FieldString from "../../../fields/fields/FieldString.js";
import FieldSchema from "../../../fields/fields/FieldSchema.js";
import SystemConfigurationService from "../../../configurations/SystemConfigurationService.js";
import FieldService from "../../../fields/FieldService.js";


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