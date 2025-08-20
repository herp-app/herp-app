import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import { IFieldString } from '../../../../../fields/fields/FieldString';
import BaseCollection from '../../../../../fields/BaseCollection';
import axios from 'axios';

/**
 * NodeType for making a simple fetch request
 *
 * @export
 * @class FetchNode
 * @extends {NodeType}
 */
export default class FetchNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.61007b890ffb02fb6a61f9bf',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'FetchNode',
        label: 'Fetches data from a remote endpoint',
        description: "This block will fetch content from hERP with given parameters like sort or filters. The fetched data can be accessed from other nodes",
        icon: "storage",
        nodeType: 'output',
        configurationSchema: {
            url: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'url',
                label: 'URL to fetch from',
            } as IFieldString,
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
    };
    
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(FetchNode.meta);

    public async process(input: { data: BaseCollection }, configuration: { url: string }) {
        if (input?.data === undefined) {
            await axios.get(configuration.url);
            return;
        }
        const payload = input.data instanceof BaseCollection ? input.data.getValuesSave() : input.data;
        await axios.post(configuration.url, {
            method: "POST",
            body: JSON.stringify(payload),
        });
        return;
    }
}
