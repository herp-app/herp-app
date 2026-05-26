import type { INodeTypeMeta } from '../../NodeTypeMeta.js';
import type { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown.js';
import type { IFieldReference } from '../../../../../fields/fields/FieldReference.js';
import type { IContent } from '../../../../../content/Content.js';
import type { Hid } from 'herp-types';
import NodeTypeMeta from '../../NodeTypeMeta.js';
import NodeType from '../../NodeType.js';
import { ValidationMode } from '../../../../../schemas/ISchema.js';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema.js';
import BaseCollection from '../../../../../fields/BaseCollection.js';
import Resolver from '../../../../../resolver/Resolver.js';
import ContentService from '../../../../../content/ContentService.js';

/**
 * NodeType for change content inside a form collaboration
 *
 * @export
 * @class FormCollaborationChangeNode
 * @extends {NodeType}
 */
export default class ContentUpdateNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.636506b296ab2e13399d3f84',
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

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(ContentUpdateNode.meta);

    public async onInit(): Promise<void> {
        
    }
    

    public async process(input: { content: BaseCollection}, configuration: { entity: Hid<"Entity"> }) {
        const values = input.content.getValuesSave().data as IContent;
        const entityBC = await Resolver.resolve("Entity", configuration.entity);
        const entity = entityBC.name;
        const bundle = (await Resolver.resolve("Bundle", entityBC.bundle)).name;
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
