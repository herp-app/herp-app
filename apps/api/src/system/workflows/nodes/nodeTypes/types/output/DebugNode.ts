import NodeTypeMeta from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import { IFieldBoolean } from '../../../../../fields/fields/FieldBoolean';
import BaseCollection from '../../../../../fields/BaseCollection';
import { consoleLog } from '../../../../../utils/helper';

/**
 * NodeType for logging to the console and easy debugging
 *
 * @export
 * @class DebugNode
 * @extends {NodeType}
 */
export default class DebugNode extends NodeType {
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build({
        _hid: 'nodeTypeMeta.60bebe3cbe2e9d6da93ce844',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'DebugNode',
        label: 'Outputs to the console',
        nodeType: 'output',
        configurationSchema: {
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
        inputs: {
            data: {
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
