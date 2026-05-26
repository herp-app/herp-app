import { jest } from '@jest/globals';
import type Job from "../../../../../workflowsExecution/job/Job.js";
import type Scope from "../../../../../workflowsExecution/scope/Scope.js";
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

const { default: ConfigurationGenerator } = await import("../../../../../../../test/ConfigurationGenerator.js");
const { default: TestSetup } = await import("../../../../../../../test/TestSetup.js");
const { default: ReferenceValue } = await import("../../../../../fields/fields/ReferenceValue.js");
const { default: Schema } = await import("../../../../../schemas/Schema.js");
const { default: Job } = await import("../../../../../workflowsExecution/job/Job.js");
const { default: Scope } = await import("../../../../../workflowsExecution/scope/Scope.js");
const { default: NodeConfiguration } = await import("../../../nodeConfiguration/NodeConfiguration.js");
const { default: NodeConfigurationSchema } = await import("../../../nodeConfiguration/NodeConfigurationSchema.js");
const { default: NodeTypeService } = await import("../../NodeTypeService.js");
const { default: DelayNode } = await import("./DelayNode.js");

describe.skip("Tests DelayNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "utility",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.60bed8d698467391d6105d01'"),
            configurationData: {
                delay: 500,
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
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => DelayNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should wait for a given time and then should set output", (done) => {
        const content = new Schema("content").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new DelayNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        node.setInputData("data", content);

        expect(processSpy).toHaveBeenCalled();

        setTimeout(() => {
            const output = node.getOutputData("data");
            expect(output).toBeUndefined();
            done();
        }, 100);
        setTimeout(() => {
            const output = node.getOutputData("data");
            expect(output).toBeDefined();
            expect(output).toEqual(content);
            done();
        }, 600);
    });
});
