import type { INodeConfiguration } from './NodeConfiguration.js';
import type { INodeTypeMeta } from '../nodeTypes/NodeTypeMeta.js';
import type { IValues } from "../../../fields/BaseCollection.js";
import _ from 'lodash';
import NodeConfiguration from './NodeConfiguration.js';
import Schema from "../../../schemas/Schema.js";
import FieldString from "../../../fields/fields/FieldString.js";
import FieldDocument from "../../../fields/fields/FieldDocument.js";
import NodeTypeService from "../nodeTypes/NodeTypeService.js";

/**
 * A Schema that handles the NodeConfiguration
 *
 * @export
 * @class NodeConfigurationSchema
 * @extends {Schema}
 */
export default class NodeConfigurationSchema extends Schema {
    constructor() {
        super('NodeConfiguration');

        this.setField(
            'id',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'id',
                label: 'Id',
            }),
        );

        this.setField(
            'position',
            new FieldDocument({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'document',
                name: 'position',
                label: 'Position',
                optional: true,
                fields: {
                    x: {
                        type: 'field',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: 'number',
                        name: 'x',
                        label: 'X',
                    },
                    y: {
                        type: 'field',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: 'number',
                        name: 'y',
                        label: 'Y',
                    },
                }
            }),
        );

        this.setField(
            'data',
            new FieldDocument({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'document',
                name: 'data',
                label: 'Node Data',
                fields: {
                    nodeReference: {
                        type: 'field',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: 'reference',
                        name: 'nodeReference',
                        label: 'Node Reference',
                        reference: { type: 'NodeTypeMeta' },
                    },
                    configurationData: {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'configurationData',
                        label: 'Configuration',
                        optional: true,
                    },
                    inputData: {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'inputData',
                        label: 'Input',
                        optional: true,
                    },
                }
            }),
        );
    }

    /**
     * Builds an NodeConfiguration instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {NodeConfigurationSchema}
     * @memberof NodeTypeMetaSchema
     */
    build(data: INodeConfiguration, dataBeforeUpdate?: IValues): NodeConfiguration {
        // nodeReference is now a primitive hid string after the
        // Hid-string refactor, but legacy code paths may still pass a
        // populated INodeTypeMeta object — handle both.
        const nodeRef = data.data.nodeReference;
        const hid = (typeof nodeRef === "string" || nodeRef instanceof String)
            ? String(nodeRef)
            : String((nodeRef as INodeTypeMeta)._hid ?? "");
        const configuration = NodeTypeService.getInstance().getNodeTypeMetaById(hid);

        this.setField(
            'data',
            new FieldDocument({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'document',
                name: 'data',
                label: 'Node Data',
                fields: {
                    nodeReference: {
                        type: 'field',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: 'reference',
                        name: 'nodeReference',
                        label: 'Node Reference',
                        reference: { type: 'NodeTypeMeta' },
                    },
                    configurationData: configuration?.configurationSchema !== undefined ? {
                        type: 'field',
                        fieldType: 'document',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'configuration',
                        label: 'Configuration of the node',
                        fields: configuration.configurationSchema,
                        optional: true,
                    } : {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'configurationData',
                        label: 'Configuration',
                        optional: true,
                    },
                    inputData: {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'inputData',
                        label: 'Input',
                        optional: true,
                    },
                }
            }),
        );

        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new NodeConfiguration(fieldsValues.values as INodeConfiguration, new NodeConfigurationSchema().load(this.getDefinition()));
    }
}
