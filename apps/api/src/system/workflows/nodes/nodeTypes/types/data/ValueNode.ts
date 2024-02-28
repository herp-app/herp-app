import NodeTypeMeta from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import { IFieldString } from '../../../../../fields/fields/FieldString';
import BaseCollection, { IValues } from '../../../../../fields/BaseCollection';
import { IFieldSchema } from '../../../../../fields/fields/FieldSchema';
import Schema from '../../../../../schemas/Schema';

/**
 * NodeType for making a simple fetch request
 *
 * @export
 * @class ValueNode
 * @extends {NodeType}
 */
export default class ValueNode extends NodeType {
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build({
        _hid: 'nodeTypeMeta.611a4ebf3fa8ccf5fcd80a6e',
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
        outputs: {
            value: {
                unknown: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,
            } as ISchema,
        },
    });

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
