import { IFieldReference } from '../../../../../fields/fields/FieldReference';
import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import Entity from '../../../../../entities/Entity';
import { ISchema } from '../../../../../schemas/ISchema';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import Content, { IContent } from '../../../../../content/Content';
import TriggerNodeType from '../../TriggerNodeType';
import ContentService from '../../../../../content/ContentService';
import EntityService from '../../../../../entities/EntityService';
import ReferenceValue from '../../../../../fields/fields/ReferenceValue';
import { IFieldUnknown } from '../../../../../fields/fields/FieldUnknown';
import { JobStartPayload } from '../../../../../workflowsExecution/job/JobService';
import { IPortsData } from '../../../../IWorkflow';
import User from '../../../../../user/User';
import { IFieldMultiple } from '../../../../../fields/fields/FieldMultiple';
import { IFieldDocument } from '../../../../../fields/fields/FieldDocument';
import Schema from '../../../../../schemas/Schema';
import { IValues } from '../../../../../fields/BaseCollection';

/**
 * A trigger NodeType for when a Content gets updated
 *
 * @export
 * @class ContentDidUpdateNode
 * @extends {TriggerNodeType}
 */
export default class ContentDidCreateNode extends TriggerNodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.61265a3fadae805b7bb9a852',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'ContentDidCreateNode',
        label: 'Content Did Create',
        description: "This block will start an execution when new content is created. It will run after the content is added to the database. The values of the created content can be accessed from other nodes",
        icon: "note_add",
        nodeType: 'trigger',
        configurationSchema: {
            entity: {
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
            } as IFieldReference,
            excludeTriggerBy: {
                type: 'field',
                fieldType: 'multiple',
                name: 'excludeTriggerBy',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Exclude Users when trigger',
                description: "This trigger will not be fired when a user triggers the event listed in here",
                optional: true,
                items: {
                    type: 'field',
                    fieldType: 'reference',
                    name: 'excludedUser',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: 'User',
                    reference: { type: 'Content__system__users' },
                } as IFieldReference,
            } as IFieldMultiple,
        },
        staticOutputs: {
            content: {
                    type: 'field',
                    fieldType: 'document',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'contentOutput',
                    label: 'Content after creation',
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
                    }
                } as IFieldDocument,
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(ContentDidCreateNode.meta);

    async onInit() {
        const entityId = this.nodeConfiguration.data.configurationData['entity'] as ReferenceValue;
        const entity = EntityService.getInstance().getEntityById(entityId.toString());
        const contentSchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);

        const newMetaData = {
            ...(this.metaData.getValuesSave() as INodeTypeMeta),
        } as INodeTypeMeta;
        newMetaData.staticInputs.content.fields = contentSchema.getDefinition();
        newMetaData.staticOutputs.content.fields = contentSchema.getDefinition();

        this.metaData = this.metaData.schema.build(newMetaData, this.metaData.getValuesSave());
    }

    public async onTriggerCheck(input: { content: Content, user: User}, configuration: { entity: ReferenceValue, excludeTriggerBy?: ReferenceValue<"User">[] }) {
        if (configuration.excludeTriggerBy && configuration.excludeTriggerBy.find(user => user.toString() === input.user._hid.toString())) {
            return false;
        }
        const contentId = input.content._hid.getType().split('__');
        const contentBundle: string = contentId[1];
        const contentEntity: string = contentId[2];
        const entity = await configuration.entity.getPopulatedData() as Entity;
        const bundle = await entity.bundle.getPopulatedData();
        if (bundle.name === contentBundle && entity.name === contentEntity) {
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
        const raw = JSON.parse(jobData) as {[key: string]: IValues};
        
        const data: JobStartPayload = new Schema("JobStartPayload").load(this.metaData.staticInputs).build(raw);
        return data;
    }

    public async process(input: { content: Content, user: User }, configuration: { entity: ReferenceValue, excludeTriggerBy?: ReferenceValue<"User">[]  }) {
        return { content: input.content };
    }
}
