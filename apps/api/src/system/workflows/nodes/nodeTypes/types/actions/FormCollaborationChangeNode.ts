import NodeTypeMeta from '../../NodeTypeMeta.js';
import type { INodeTypeMeta } from '../../NodeTypeMeta.js';
import NodeType from '../../NodeType.js';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema.js';
import type { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown.js';
import type { IFieldString } from '../../../../../fields/fields/FieldString.js';
import BaseCollection from '../../../../../fields/BaseCollection.js';
import type { IValues } from '../../../../../fields/BaseCollection.js';
import type { IFieldReference } from '../../../../../fields/fields/FieldReference.js';
import { deepOmit } from '../../../../../utils/helper.js';

/**
 * NodeType for change content inside a form collaboration
 *
 * @export
 * @class FormCollaborationChangeNode
 * @extends {NodeType}
 */
export default class FormCollaborationChangeNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.611a1662f66d33d7b937e69a',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'FormCollaborationChangeNode',
        label: 'Form Collaboration Change',
        nodeType: 'action',
        configurationSchema: {
            form: {
                type: 'field',
                fieldType: 'reference',
                name: 'form',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Form',
                reference: { type: 'Form' },
                description: "The Form this the changes will be apply on."
            } as IFieldReference,
        },
        staticInputs: {
            content: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
                optional: true,
            } as IFieldUnknown,
            collaborationId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'collaborationId',
                label: 'Collaboration',
            } as IFieldString,
            unchanged: {
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
                optional: true,
            } as IFieldReference,
        },
    };

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(FormCollaborationChangeNode.meta);

    public async onInit(): Promise<void> {
        
    }
    

    public async process(input: { content: BaseCollection, collaborationId: BaseCollection, unchanged: BaseCollection }, configuration: { formId: string }) {
        const collaborationId: string = input.collaborationId.getValuesSave().collaborationId as string;
        const values = input.content.getValuesSave() as IValues;
        const unchanged = deepOmit(input.unchanged.getValuesSave(), ["_id", "_hid"]);

       try {
        //    const user = await this._job.createdBy.getPopulatedData();
        //     const latestFormValues = deepOmit(await FormCollaborationResolver.getInstance().getValues(collaborationId, configuration.formId, user), ["_id", "_hid"]);
        //     if (isEqual(latestFormValues, unchanged)) {
        //         await FormCollaborationResolver.getInstance().setValue(collaborationId, configuration.formId, values, user, false);
        //     }
       } catch (e) {
           this.logError(e.message, e);
       }
    }
}
