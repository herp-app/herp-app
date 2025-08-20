import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import Content from '../../../../../content/Content';
import { IFieldNumber } from '../../../../../fields/fields/FieldNumber';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';

/**
 * A NodeType for adding extra delay
 *
 * @export
 * @class DelayNode
 * @extends {NodeType}
 */
export default class DelayNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.60bed8d698467391d6105d01',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'DelayNode',
        label: 'Delay / Wait',
        description: "Waits a given time before continuing.",
        nodeType: 'utility',
        configurationSchema: {
            delay: {
                type: 'field',
                fieldType: 'number',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'delay',
                label: 'Delay',
                defaultValue: 1000,
            } as IFieldNumber,
        },
        staticInputs: {
            data: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
                optional: true,
            } as IFieldUnknown,
        },
        staticOutputs: {
            data: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
            } as IFieldUnknown,
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(DelayNode.meta);

    public async process(input: { data: Content }, configuration: { delay: number }) {
        await new Promise((resolve) => setTimeout(resolve, configuration.delay));
        return { data: input.data };
    }
}
