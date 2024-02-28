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
            'name',
            new FieldString({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'string',
                name: 'name',
                label: 'Name',
            }),
        );

        this.setField(
            'nodeReference',
            new FieldReference({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'reference',
                name: 'nodeReference',
                label: 'Node Reference',
                reference: { type: 'nodeTypeMeta' },
            }),
        );

        this.setField(
            'configuration',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'configuration',
                label: 'Configuration',
                optional: true,
            }),
        );

        this.setField(
            'from',
            new FieldMultiple({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'multiple',
                name: 'from',
                label: 'From',
                optional: true,
                items: {
                    type: 'field',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: 'document',
                    name: 'from_settings',
                    label: 'From settings',
                    fields: {
                        address: {
                            type: 'field',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: 'reference',
                            name: 'address',
                            label: 'Address',
                            reference: { type: 'NodeConfiguration' },
                        } as IFieldReference,
                        source: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'source',
                            label: 'Source',
                        } as IFieldString,
                        destination: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'destination',
                            label: 'Destination',
                        } as IFieldString,
                    },
                } as IFieldDocument,
            }),
        );

        this.setField(
            'to',
            new FieldMultiple({
                type: 'field',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: 'multiple',
                name: 'to',
                label: 'To',
                optional: true,
                items: {
                    type: 'field',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: 'document',
                    name: 'to_settings',
                    label: 'To settings',
                    fields: {
                        address: {
                            type: 'field',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            fieldType: 'reference',
                            name: 'address',
                            label: 'Address',
                            reference: { type: 'NodeConfiguration' },
                        } as IFieldReference,
                        source: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'source',
                            label: 'Source',
                        } as IFieldString,
                        destination: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'destination',
                            label: 'Destination',
                        } as IFieldString,
                    },
                } as IFieldDocument,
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
        const configuration = NodeTypeService.getInstance().getNodeTypeMetaById(data.nodeReference.toString());

        if (configuration?.configurationSchema !== undefined) {
            const isOptional = Object.values(configuration.configurationSchema).every((field) => field?.optional === true);
            this.setField(
                'configuration',
                new FieldDocument({
                    type: 'field',
                    fieldType: 'document',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'configuration',
                    label: 'Configuration of the node',
                    fields: configuration.configurationSchema,
                    optional: isOptional,
                } as IFieldDocument),
            );
        }

        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new NodeConfiguration(fieldsValues.values as INodeConfiguration, new NodeConfigurationSchema().load(this.getDefinition()));
    }
}
