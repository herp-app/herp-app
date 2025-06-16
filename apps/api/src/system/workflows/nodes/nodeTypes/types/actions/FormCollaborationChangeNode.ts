import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import { IFieldString } from '../../../../../fields/fields/FieldString';
import BaseCollection, { IValues } from '../../../../../fields/BaseCollection';
import { IFieldReference } from '../../../../../fields/fields/FieldReference';
import FormCollaborationResolver from '../../../../../../resolvers/FormCollaborationResolver';
import { isEqual } from 'lodash';
import { deepOmit } from '../../../../../utils/helper';

/**
 * NodeType for change content inside a form collaboration
 *
 * @export
 * @class FormCollaborationChangeNode
 * @extends {NodeType}
 */
export default class FormCollaborationChangeNode extends NodeType {
    static metaDataSchema: INodeTypeMeta = {
        _hid: 'nodeTypeMeta.611a1662f66d33d7b937e69a',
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
        inputs: {
            content: {
                content: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,

            } as ISchema,
            collaborationId: {
                collaborationId: {
                    type: 'field',
                    fieldType: 'string',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'collaborationId',
                    label: 'Collaboration',
                } as IFieldString,
            } as ISchema,
            unchanged: {
                entity: {
                    type: 'field',
                    fieldType: 'reference',
                    name: 'entity',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: 'Entity',
                    reference: { type: 'Entity' },
                    optional: true,
                } as IFieldReference,
            } as ISchema,
        },
    };

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(FormCollaborationChangeNode.metaDataSchema);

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
