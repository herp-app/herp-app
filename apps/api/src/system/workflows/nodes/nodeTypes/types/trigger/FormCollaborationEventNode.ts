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

/**
 * A trigger NodeType for when a FormCollaboration gets updates
 *
 * @export
 * @class FormCollaborationEventNode
 * @extends {TriggerNodeType}
 */
export default class FormCollaborationEventNode extends TriggerNodeType {
    static metaDataSchema: INodeTypeMeta = {
        _hid: 'nodeTypeMeta.6111155fe791ec17d464df45',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'FormCollaborationEventNode',
        label: 'Trigger on Collaboration Events',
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
        inputs: {
            changed: {
                content: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,
            } as ISchema,
            unchanged: {
                content: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,
            } as ISchema,
            formId: {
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
            } as ISchema,
        },
        outputs: {
            changed: {
                entity: {
                    type: 'field',
                    fieldType: 'reference',
                    name: 'entity',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: 'Entity',
                    reference: { type: 'Entity' },
                } as IFieldReference,
            } as ISchema,
            unchanged: {
                entity: {
                    type: 'field',
                    fieldType: 'reference',
                    name: 'entity',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: 'Entity',
                    reference: { type: 'Entity' },
                } as IFieldReference,
            } as ISchema,
            formId: {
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
            } as ISchema,
        },
    };

    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(FormCollaborationEventNode.metaDataSchema);

    async onInit() {
        const formId = this.nodeConfiguration.configuration['form'] as ReferenceValue<"Form">;
        const form = FormService.getInstance().getFormById(formId.toString());
        const entityId = form.entity;
        const entity = EntityService.getInstance().getEntityById(entityId.toString());
        const contentSchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);

        const newMetaData = {
            ...(this.metaData.getValuesSave() as INodeTypeMeta),
        } as INodeTypeMeta;

        // Alter inputs of the node
        newMetaData.inputs = {
            unchanged: partialSchema(contentSchema).getDefinition(),
            changed: partialSchema(contentSchema).getDefinition(),
        };

        this.metaData = this.metaData.schema.build(newMetaData, this.metaData.getValuesSave());
    }

    public async onTriggerCheck(input: { changed: Content, unchanged?: Content, formId: BaseCollection }, configuration: { form: ReferenceValue<"Form"> }) {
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
        

        const form = await FormService.getInstance().getFormById(raw.formId.formId);
        const formEntity = await form.entity.getPopulatedData();
        const schema = ContentService.getInstance().getContentSchemaByName(formEntity.bundle, formEntity.name);

        const contentSchemaPartial = partialSchema(schema);
        const data: JobStartPayload = {
            changed: contentSchemaPartial.build(raw.changed, undefined, {keepEmptyValues: true}),
            unchanged: contentSchemaPartial.build(raw.unchanged, undefined, {keepEmptyValues: true}),
            formId: new Schema("formId")
                .load(FormCollaborationEventNode.metaDataSchema.outputs.formId)
                .build({
                    formId: raw.formId.formId, 
                    collaborationId: raw.formId.collaborationId, 
                }),
        };

        return data;
    }

    public async process(input: { changed: Content, unchanged?: Content, formId: BaseCollection }, configuration: { form: ReferenceValue<"Form"> }) {
        return { changed: input.changed, unchanged: input.unchanged, formId: input.formId, };
    }
}
