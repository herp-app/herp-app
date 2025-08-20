import * as _ from 'lodash';
import NodeConfiguration, { INodeConfiguration } from './NodeConfiguration';

import { IValues } from "../../../fields/BaseCollection";
import Schema from "../../../schemas/Schema";
import FieldString, { IFieldString } from "../../../fields/fields/FieldString";
import FieldReference, { IFieldReference } from "../../../fields/fields/FieldReference";
import FieldMultiple from "../../../fields/fields/FieldMultiple";
import FieldDocument, { IFieldDocument } from "../../../fields/fields/FieldDocument";
import NodeTypeService from "../nodeTypes/NodeTypeService";
import FieldUnknown from "../../../fields/fields/FieldUnknown";
import ReferenceValue from '../../../fields/fields/ReferenceValue';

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
        const configuration = NodeTypeService.getInstance().getNodeTypeMetaById(data.data.nodeReference instanceof ReferenceValue ? data.data.nodeReference.toString() : data.data.nodeReference._hid.toString());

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
