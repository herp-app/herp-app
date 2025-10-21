import type { INodeTypeMeta } from '../../NodeTypeMeta.js';
import type { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown.js';
import type { IFieldBoolean } from '../../../../../fields/fields/FieldBoolean.js';
import type { IFieldString } from '../../../../../fields/fields/FieldString.js';
import type { ISchema } from '../../../../../schemas/ISchema.js';
import NodeTypeMeta from '../../NodeTypeMeta.js';
import NodeType from '../../NodeType.js';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema.js';
import BaseCollection from '../../../../../fields/BaseCollection.js';
import { consoleLog } from '../../../../../utils/helper.js';
import Schema from '../../../../../schemas/Schema.js';

/**
 * NodeType for logging to the console and easy debugging
 *
 * @export
 * @class DebugNode
 * @extends {NodeType}
 */
export default class DebugNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'DebugNode',
        label: 'Outputs to the console',
        nodeType: 'output',
        configurationSchema: {
            text: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'customText',
                label: 'Custom Text',
                optional: true,
            } as IFieldString,
            verbose: {
                type: 'field',
                fieldType: 'boolean',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'verbose',
                label: 'Verbose Output',
                optional: true,
                defaultValue: false,
            } as IFieldBoolean,
        },
        staticInputs: {
            data: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'data',
                label: 'Data to log',
            } as IFieldUnknown,
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(DebugNode.meta);

    public async getInputSchema(): Promise<ISchema> {
        let inputSchema = new Schema("DebugNodeInputs").load(DebugNode.meta.staticInputs).getDefinition();
        delete inputSchema._hid;
        return inputSchema;
    }

    public async process(input: { data: any}, configuration: { verbose: boolean }) {
        if (configuration?.verbose === true || !(input.data instanceof BaseCollection)) {
            consoleLog('DEBUG NODE: ', input.data);
            return;
        }

        if (Object.keys(input.data.values).length > 2) {
            consoleLog('DEBUG NODE: ', input.data.values);
        }

        const entries = { ...input.data.values };
        delete entries._hid;
        const keys = Object.keys(entries);
        
        consoleLog('DEBUG NODE: ', input.data.values[keys[0]]);
        return;
    }
}
