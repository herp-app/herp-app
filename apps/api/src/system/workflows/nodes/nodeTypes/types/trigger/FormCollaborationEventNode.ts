import { IFieldReference } from '../../../../../fields/fields/FieldReference';
import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import Content, { IContent } from '../../../../../content/Content';
import TriggerNodeType from '../../TriggerNodeType';
import ContentService from '../../../../../content/ContentService';
import EntityService from '../../../../../entities/EntityService';
import ReferenceValue from '../../../../../fields/fields/ReferenceValue';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import FormService from '../../../../../forms/FormService';
import { IFieldString } from '../../../../../fields/fields/FieldString';
import BaseCollection from '../../../../../fields/BaseCollection';
import { IPortsData } from '../../../../IWorkflow';
import { JobStartPayload } from '../../../../../workflowsExecution/job/JobService';
import { partialSchema } from '../../../../../schemas/SchemaUtils';
import Schema from '../../../../../schemas/Schema';
import { IFieldDocument } from '../../../../../fields/fields/FieldDocument';

/**
 * A trigger NodeType for when a FormCollaboration gets updates
 *
 * @export
 * @class FormCollaborationEventNode
 * @extends {TriggerNodeType}
 */
export default class FormCollaborationEventNode extends TriggerNodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.6111155fe791ec17d464df45',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'FormCollaborationEventNode',
        label: 'Collaboration Events',
        description: "Whenever a change in a selected form occurs this block will start an execution.",
        icon: "keyboard",
        nodeType: 'trigger',
        configurationSchema: {
            form: {
                type: 'field',
                fieldType: 'reference',
                name: 'form',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Form',
                reference: { type: 'Form' },
                description: "The Form this trigger will react on when a user changes content."
            } as IFieldReference,
        },
        staticInputs: {
            changed: {
                type: 'field',
                fieldType: 'document',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
                optional: true,
                fields: {
                    emp: {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'input',
                        label: 'input',
                        optional: true,
                    } as IFieldUnknown,
                },
            } as IFieldDocument,
            unchanged: {
                type: 'field',
                fieldType: 'document',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'input',
                label: 'input',
                optional: true,
                fields: {
                    emp: {
                        type: 'field',
                        fieldType: 'unknown',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'input',
                        label: 'input',
                        optional: true,
                    } as IFieldUnknown,
                },
            } as IFieldDocument,
            formId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'formId',
                label: 'Form',
            } as IFieldString,
            collaborationId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'collaborationId',
                label: 'Collaboration',
            } as IFieldString,
        },
        staticOutputs: {
            changed: {
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
            } as IFieldReference,
            unchanged: {
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
            } as IFieldReference,
            formId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'formId',
                label: 'Form',
            } as IFieldString,
            collaborationId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'collaborationId',
                label: 'Collaboration',
            } as IFieldString,
        },
    };

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(FormCollaborationEventNode.meta);

    async onInit() {
        const formId = this.nodeConfiguration.data.configurationData['form'] as ReferenceValue<"Form">;
        const form = FormService.getInstance().getFormById(formId.toString());
        const entityId = form.entity;
        const entity = EntityService.getInstance().getEntityById(entityId.toString());
        const contentSchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);

        const newMetaData = {
            ...(this.metaData.getValuesSave() as INodeTypeMeta),
        } as INodeTypeMeta;

        // Alter inputs of the node
        newMetaData.staticInputs.unchanged.fields = partialSchema(contentSchema).getDefinition();
        newMetaData.staticInputs.changed.fields = partialSchema(contentSchema).getDefinition();

        this.metaData = this.metaData.schema.build(newMetaData, this.metaData.getValuesSave());
    }

    public async onTriggerCheck(input, configuration: { form: ReferenceValue<"Form"> }) {
        const form = await configuration.form.getPopulatedData();
        if (form._hid.toString() === input.formId.getValuesSave().formId) {
            return true;
        }
        return false;
    }

    public convertJobData(jobData: IPortsData): string {
        const data = {};
        Object.entries(jobData).forEach(([key, value]) => {
            data[key] = value.getValuesSave();
        });

        return JSON.stringify(data);
    }

    public async parseJobData(jobData: string): Promise<JobStartPayload>  {
        const raw = JSON.parse(jobData) as {changed: IContent, unchanged: IContent, formId: {formId: string, collaborationId: string} };
        
        const data: JobStartPayload = new Schema("JobStartPayload").load(this.metaData.staticInputs).build(raw);
        return data;
    }

    public async process(input, configuration: { form: ReferenceValue<"Form"> }) {
        return { changed: input.changed, unchanged: input.unchanged, formId: input.formId, };
    }
}
