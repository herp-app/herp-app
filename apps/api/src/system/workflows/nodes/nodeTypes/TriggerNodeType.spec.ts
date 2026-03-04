import { jest } from '@jest/globals';
import type { IValues } from "../../../fields/BaseCollection.js";
import type Job from "../../../workflowsExecution/job/Job.js";
import type { INodeConfiguration } from "../nodeConfiguration/NodeConfiguration.js";
import type NodeTypeMeta from "./NodeTypeMeta.js";

// Mock Job Class
jest.unstable_mockModule('../../../workflowsExecution/job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
        };
      })
    };
  });

const { default: ConfigurationGenerator } = await import("../../../../../test/ConfigurationGenerator.js");
const { default: TestSetup } = await import("../../../../../test/TestSetup.js");
const { default: BaseCollection } = await import("../../../fields/BaseCollection.js");
const { default: ReferenceValue } = await import("../../../fields/fields/ReferenceValue.js");
const { default: Schema } = await import("../../../schemas/Schema.js");
const { deepOmit } = await import("../../../utils/helper.js");
const { default: Job } = await import("../../../workflowsExecution/job/Job.js");
const { default: NodeConfiguration } = await import("../nodeConfiguration/NodeConfiguration.js");
const { default: NodeConfigurationSchema } = await import("../nodeConfiguration/NodeConfigurationSchema.js");
const { default: NodeTypeMetaSchema } = await import("./NodeTypeMetaSchema.js");
const { default: NodeTypeService } = await import("./NodeTypeService.js");
const { default: TriggerNodeType } = await import("./TriggerNodeType.js");

let nodeTypeMeta: NodeTypeMeta;

// Create a NodeTest class sibling of abstract class NodeType
class NodeTest extends TriggerNodeType {
    public metaData: NodeTypeMeta = nodeTypeMeta;
    public async process(input: { data: any}, configuration: { verbose: boolean }) {}
    public async onTriggerCheck(input, configuration) {
        return false;
    }
}

const nodeConfigurationValues: INodeConfiguration = {
    id: "testNode",
    positionAbsolute: { x: 0, y: 0 },
    type: "output",
    data: {
        nodeReference: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844'"), // id does not matter because of mocks
        configurationData: {},
    },
};

describe.skip("Tests TriggerNodeType", () => {
    const test = new TestSetup();
    let job: Job;


    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");

        nodeTypeMeta = new NodeTypeMetaSchema().build({
            _hid: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844',
            type: 'nodeTypeMeta',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            name: 'DebugNode',
            label: 'Outputs to the console',
            nodeType: 'output',
            staticInputs: {
                fieldName: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    name: 'fieldName',
                    label: 'fieldName',
                    optional: true,
                },
            },
        });
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => nodeTypeMeta);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should convert job data to a json string", async () => {
        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new NodeTest(nodeConfiguration, job);

        const serialized = node.convertJobData({fieldName: data});
        const parsed = JSON.parse(serialized);

        expect(parsed).toHaveProperty("fieldName");
        expect(parsed.fieldName.schemaName).toBe("data");
        expect(parsed.fieldName.values).toMatchObject({text: "Hello World"});
        expect(deepOmit(parsed.fieldName.schemaDefinition, ["bundle"])).toEqual(deepOmit(data.schema.getDefinition() as IValues, ["bundle"]));
    });

    it ("should parse job data to a BasceCollection", async () => {
        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);
        const serialized = node.convertJobData({fieldName: data});
        const parsed = await node.parseJobData(serialized);

        expect(parsed).toHaveProperty("fieldName");
        expect(parsed.fieldName).toBeInstanceOf(BaseCollection);
        expect(parsed.fieldName.schema.name).toBe("data");
        expect(parsed.fieldName.getValuesSave()).toEqual(data.getValuesSave());

    });

});
