import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema, ValidationMode } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import BaseCollection from '../../../../../fields/BaseCollection';
import { IFieldReference } from '../../../../../fields/fields/FieldReference';
import ReferenceValue from '../../../../../fields/fields/ReferenceValue';
import { IContent } from '../../../../../content/Content';
import ContentService from '../../../../../content/ContentService';

/**
 * NodeType for change content inside a form collaboration
 *
 * @export
 * @class FormCollaborationChangeNode
 * @extends {NodeType}
 */
export default class ContentUpdateNode extends NodeType {
    static metaDataSchema: INodeTypeMeta = {
        _hid: 'nodeTypeMeta.636506b296ab2e13399d3f84',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'ContentUpdateNode',
        label: 'Update Content',
        nodeType: 'action',
        configurationSchema: {
            entity: {
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
            } as IFieldReference,
        },
        inputs: {
            content: {
                data: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,
            } as ISchema,
        },
    };

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(ContentUpdateNode.metaDataSchema);

    public async onInit(): Promise<void> {
        
    }
    

    public async process(input: { content: BaseCollection}, configuration: { entity: ReferenceValue<"Entity"> }) {
        const values = input.content.getValuesSave().data as IContent;
        const entityBC = await configuration.entity.getPopulatedData();
        const entity = entityBC.name;
        const bundle = (await entityBC.bundle.getPopulatedData()).name;
        const id = values._hid.toString();

       try {
            const loadedContent = await ContentService.getInstance().getByNameAndId({bundle, entity, id, validationOptions: { validationMode: ValidationMode.saveLoad}});
            const contentUpdateData = loadedContent.schema.build({...values}, loadedContent.values);
            const contentToReturn = await ContentService.getInstance().update(id, contentUpdateData);

            return { content: contentToReturn };
       } catch (e) {
           this.logError(e.message, e);
       }
    }
}
