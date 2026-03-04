import { jest } from '@jest/globals';
import type { INodeConfiguration } from "../../nodeConfiguration/NodeConfiguration.js";

// Mock Job Class
jest.unstable_mockModule('../../../../workflowsExecution/job/Job', () => {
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

const { createNodeType } = await import("./index.js");
const { default: TestSetup } = await import("../../../../../../test/TestSetup.js");
const { default: ReferenceValue } = await import("../../../../fields/fields/ReferenceValue.js");
const { default: Job } = await import("../../../../workflowsExecution/job/Job.js");
const { default: NodeConfiguration } = await import("../../nodeConfiguration/NodeConfiguration.js");
const { default: NodeConfigurationSchema } = await import("../../nodeConfiguration/NodeConfigurationSchema.js");
const { default: DelayNode } = await import("./utility/DelayNode.js");

describe("Tests for nodeTypes", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    const nodeConfigurationValues: INodeConfiguration = {
        id: "delayNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "utility",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.60bed8d698467391d6105d01"),
            configurationData: {
                verbose: false,
            },
        },
    };
    const job = new Job(null, null);

    it ("should create a node type instance", async () => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = await createNodeType(nodeConfiguration, job);

        expect(node).toBeInstanceOf(DelayNode);
    });
});
