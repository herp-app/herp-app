import { jest } from '@jest/globals';
import type { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";

// Mock Job Class
jest.unstable_mockModule('../../../../../workflowsExecution/job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
        };
      })
    };
});

// Mock Scope Class
jest.unstable_mockModule('../../../../../workflowsExecution/scope/Scope', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          checkDone: jest.fn(),
          requestDataFromNode: jest.fn(),
          sendDataToNode: jest.fn(),
        };
      })
    };
  });

// Dynamic imports AFTER mock registration
const { default: Job } = await import('../../../../../workflowsExecution/job/Job.js');
const { default: Scope } = await import('../../../../../workflowsExecution/scope/Scope.js');
const { default: ConfigurationGenerator } = await import('../../../../../../../test/ConfigurationGenerator.js');
const { default: TestSetup } = await import('../../../../../../../test/TestSetup.js');
const { default: ReferenceValue } = await import('../../../../../fields/fields/ReferenceValue.js');
const { default: Schema } = await import('../../../../../schemas/Schema.js');
const { default: NodeConfiguration } = await import('../../../nodeConfiguration/NodeConfiguration.js');
const { default: NodeConfigurationSchema } = await import('../../../nodeConfiguration/NodeConfigurationSchema.js');
const { default: NodeTypeService } = await import('../../NodeTypeService.js');
const { default: DebugNode } = await import('./DebugNode.js');

describe.skip("Tests TriggerNodeType", () => {
    const test = new TestSetup();
    let job: InstanceType<typeof Job>;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "output",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844'"),
            configurationData: {},
        },
    };

    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => DebugNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should run the processing method", async () => {
        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new DebugNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        node.setInputData("data", data);

        expect(processSpy).toHaveBeenCalled();
    });
});
