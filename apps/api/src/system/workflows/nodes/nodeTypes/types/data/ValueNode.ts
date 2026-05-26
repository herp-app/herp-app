import type { INodeTypeMeta } from '../../NodeTypeMeta.js';
import type { ISchema } from '../../../../../schemas/ISchema.js';
import type { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown.js';
import type { IValues } from '../../../../../fields/BaseCollection.js';
import type { IFieldSchema } from '../../../../../fields/fields/FieldSchema.js';
import NodeTypeMeta from '../../NodeTypeMeta.js';
import NodeType from '../../NodeType.js';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema.js';
import Schema from '../../../../../schemas/Schema.js';

/**
 * NodeType for making a simple fetch request
 *
 * @export
 * @class ValueNode
 * @extends {NodeType}
 */
export default class ValueNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.611a4ebf3fa8ccf5fcd80a6e',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'ValueNode',
        label: 'Static Value',
        nodeType: 'output',
        configurationSchema: {
            schema: {
                type: 'field',
                fieldType: 'schema',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'schema',
                label: 'Structure',
            } as IFieldSchema,
            value: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'value',
                label: 'Content',
                optional: true,
            } as IFieldUnknown,
        },
        staticOutputs: {
            value: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
                optional: true,
            } as IFieldUnknown,
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(ValueNode.meta);

    public async process(input, configuration: { schema: ISchema, value: IValues }) {
        const {schema, value} = configuration;
        try {
            const output = {
                value: new Schema("Workflow_Value").load(schema).build(value),
            } ;

            return output;
        } catch (e) {
            this.logError(e.message, e);
        }
    }
}
