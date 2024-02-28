import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import BaseCollection, { IValues } from '../../../../../fields/BaseCollection';
import Schema from '../../../../../schemas/Schema';

interface BaseCollectionMap {
    [key: string]: BaseCollection;
}

/**
 * A NodeType which extracts each Field of an BaseCollection and output every Field on a different output port 
 *
 * @export
 * @class FieldExtractorNode
 * @extends {NodeType}
 */
export default class FieldExtractorNode extends NodeType {
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build({
        _hid: 'nodeTypeMeta.60bee692a0b5eda2ac898383',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'FieldExtractorNode',
        label: 'Field Extractor Node',
        nodeType: 'utility',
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
        outputs: {},
    });

    public async process(input: { data: BaseCollection }): Promise<{ [key: string]: BaseCollection }> {
        const baseCollection = input.data;
        const fullDefinition = baseCollection.schema.getDefinition();

        const splitsDefinitions: BaseCollectionMap = {};
        Object.entries(fullDefinition).forEach(([key, iField]) => {
            const tmp = {[key]: baseCollection.values[key]};

            const schemaDefinition = { [key]: iField } as ISchema;
            const schema = new Schema(baseCollection.schema.name).load(schemaDefinition);
            splitsDefinitions[key] = schema.build(tmp as IValues);
        });

        return splitsDefinitions;
    }
}
