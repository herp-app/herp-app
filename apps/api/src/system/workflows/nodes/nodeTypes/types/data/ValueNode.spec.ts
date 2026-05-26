import { jest } from '@jest/globals';
import type { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";

// Mock Job Class
jest.unstable_mockModule('../../../../../workflowsExecution/job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
          createdBy: {
            getPopulatedData: jest.fn().mockImplementation(() => "Pumuckl"),
          },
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
const { default: BaseCollection } = await import('../../../../../fields/BaseCollection.js');
const { default: ReferenceValue } = await import('../../../../../fields/fields/ReferenceValue.js');
const { default: Schema } = await import('../../../../../schemas/Schema.js');
const { default: NodeConfiguration } = await import('../../../nodeConfiguration/NodeConfiguration.js');
const { default: NodeConfigurationSchema } = await import('../../../nodeConfiguration/NodeConfigurationSchema.js');
const { default: NodeTypeService } = await import('../../NodeTypeService.js');
const { default: ValueNode } = await import('./ValueNode.js');

describe.skip("Tests ValueNode", () => {
    const test = new TestSetup();
    let job: InstanceType<typeof Job>;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "action",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.611a1662f66d33d7b937e69a'"),
            configurationData: {
                schema: {
                    text: ConfigurationGenerator.fields.fieldString(),
                },
                value: {
                    text: "Hello World",
                }
            },
        },
    };

    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => ValueNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should provide a fix value as an output", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ValueNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        node.getOutputData("value");

        expect(processSpy).toHaveBeenCalled();
        setTimeout(() => {
            const output = node.getOutputData("value");
            expect(output).toBeInstanceOf(BaseCollection);
            expect(output.values.text).toEqual("Hello World");
            done();
        }, 100);
    });
});
