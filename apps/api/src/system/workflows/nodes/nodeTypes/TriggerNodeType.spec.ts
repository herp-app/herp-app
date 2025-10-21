import ConfigurationGenerator from "../../../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../../../test/TestSetup.js";
import BaseCollection, { IValues } from "../../../fields/BaseCollection.js";
import ReferenceValue from "../../../fields/fields/ReferenceValue.js";
import Schema from "../../../schemas/Schema.js";
import { deepOmit } from "../../../utils/helper.js";
import Job from "../../../workflowsExecution/job/Job.js";
import NodeConfiguration, { INodeConfiguration } from "../nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../nodeConfiguration/NodeConfigurationSchema.js";
import NodeTypeMeta from "./NodeTypeMeta.js";
import NodeTypeMetaSchema from "./NodeTypeMetaSchema.js";
import NodeTypeService from "./NodeTypeService.js";
import TriggerNodeType from "./TriggerNodeType.js";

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
    name: "testNode",
    nodeReference: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844'"), // id does not matter because of mocks
    configuration: {},
    from: [],
    to: [],
};

// Mock Job Class
jest.mock('../../../workflowsExecution/job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
        };
      })
    };
  });

describe("Tests TriggerNodeType", () => {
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