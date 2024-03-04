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
import { JobStartPayload } from '../../../../../workflowsExecution/job/JobService';
import { IPortsData } from '../../../../IWorkflow';
import { IFieldMultiple } from '../../../../../fields/fields/FieldMultiple';
import User from '../../../../../user/User';
import Schema from '../../../../../schemas/Schema';
import HerpId from '../../../../../utils/idProvider/IdProvider';
import NodeConfiguration from '../../../nodeConfiguration/NodeConfiguration';
import { IValues } from '../../../../../fields/BaseCollection';
import { populateByLevel } from '../../../../../schemas/SchemaUtils';

interface IContentDidUpdateNodeConfiguration extends IValues {
    entity: ReferenceValue;
    excludeTriggerBy: User[];
}

/**
 * A trigger NodeType for when a Content gets updated
 *
 * @export
 * @class ContentDidUpdateNode
 * @extends {TriggerNodeType}
 */
export default class ContentDidUpdateNode extends TriggerNodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.60bd8989fbb09614608860b6',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'ContentDidUpdateNode',
        label: 'Content Did Update',
        description: "This block will start an execution when new content is changed. It will run after the content is saved to the database. The values of the changed content can be accessed from other nodes.",
        icon: "save",
        nodeType: 'trigger',
        configurationSchema: {
            entity: {
                _hid: 'FieldReference.65279ee85d9bc3be8dd145e4',
                type: 'field',
                fieldType: 'reference',
                name: 'entity',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Entity',
                reference: { type: 'Entity' },
            } as IFieldReference,
            excludeTriggerBy: {
                _hid: 'FieldMultiple.652799cd4559f12e88fd6519',
                type: 'field',
                fieldType: 'multiple',
                name: 'excludeTriggerBy',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: 'Exclude Users when trigger',
                description: "This trigger will not be fired when a user triggers the event listed in here",
                optional: true,
                items: {
                    _hid: 'FieldReference.652799d8605cac5837888e56',
                    type: 'field',
                    fieldType: 'reference',
                    name: 'excludedUser',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: 'User',
                    reference: { type: 'Content__system__users' },
                } as IFieldReference,
            } as IFieldMultiple,
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(ContentDidUpdateNode.meta);
    public override nodeConfiguration: NodeConfiguration<IContentDidUpdateNodeConfiguration>;


    public async getInputSchema(): Promise<ISchema> {
        // no inputs on a trigger node
        return {};
    }

    public async getOutputSchema(): Promise<ISchema> {
        if (this.nodeConfiguration) {
            const entity = EntityService.getInstance().getEntityById(this.nodeConfiguration.data.configurationData?.entity.toString());
            const entityPopulated = await populateByLevel({data: entity});
            return entityPopulated.fields as ISchema;
        }
 
        return super.getInputSchema();
    }



    async onInit() {
        const entityId = this.nodeConfiguration.data.configurationData['entity'] as ReferenceValue;
        const entity = EntityService.getInstance().getEntityById(entityId.toString());
        const contentSchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);
    }

    public async onTriggerCheck(input: { content: Content, user: User }, configuration: { entity: ReferenceValue, excludeTriggerBy?: ReferenceValue<"User">[] }) {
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
        
        const data: JobStartPayload = new Schema("JobStartPayload").load(this.metaData.staticInputs).build(raw);
        return data;
    }

    public async process(input: { content: Content, user: User }, configuration: { entity: ReferenceValue, excludeTriggerBy?: ReferenceValue<"User">[] }) {
        return { content: input.content };
    }
}
