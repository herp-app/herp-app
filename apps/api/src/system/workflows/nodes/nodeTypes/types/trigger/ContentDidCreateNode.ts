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

/**
 * A trigger NodeType for when a Content gets updated
 *
 * @export
 * @class ContentDidUpdateNode
 * @extends {TriggerNodeType}
 */
export default class ContentDidCreateNode extends TriggerNodeType {
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build({
        _hid: 'nodeTypeMeta.61265a3fadae805b7bb9a852',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'ContentDidCreateNode',
        label: 'Trigger on Content Did Create',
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
        inputs: {
            content: {
                unknown: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'input',
                    label: 'input',
                    optional: true,
                } as IFieldUnknown,
            } as ISchema,
            user: {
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
        outputs: {
            content: {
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
    } as INodeTypeMeta);

    async onInit() {
        const entityId = this.nodeConfiguration.configuration['entity'] as ReferenceValue;
        const entity = EntityService.getInstance().getEntityById(entityId.toString());
        const contentSchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);

        const newMetaData = {
            ...(this.metaData.getValuesSave() as INodeTypeMeta),
        } as INodeTypeMeta;
        newMetaData.inputs = {
            content: contentSchema.getDefinition(),
        };
        newMetaData.outputs = {
            content: contentSchema.getDefinition(),
        };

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
        const raw = JSON.parse(jobData) as {[key: string]: IContent};
        
        const data: JobStartPayload = {};
        const promises = Object.entries(raw).map(async ([key, values]) => {
            const contentHid = values._hid as string;
            const [, bundle, entity] = contentHid.split(".")[0].split("__");
            const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
            data[key] = schema.build(values);
        });

        await Promise.all(promises);
        return data;
    }

    public async process(input: { content: Content, user: User }, configuration: { entity: ReferenceValue, excludeTriggerBy?: ReferenceValue<"User">[]  }) {
        return { content: input.content };
    }
}
