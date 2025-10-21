import { createNodeType } from ".";
import TestSetup from "../../../../../../test/TestSetup.js";
import ReferenceValue from "../../../../fields/fields/ReferenceValue.js";
import Job from "../../../../workflowsExecution/job/Job.js";
import NodeConfiguration, { INodeConfiguration } from "../../nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../nodeConfiguration/NodeConfigurationSchema.js";
import DelayNode from "./utility/DelayNode.js";

// Mock Job Class
jest.mock('../../../../workflowsExecution/job/Job', () => {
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

describe("Tests for nodeTypes", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });
    
    afterAll(async () => {
        await test.afterAll();
    });

    const nodeConfigurationValues: INodeConfiguration = {
        name: "delayNode",
        nodeReference: new ReferenceValue("NodeTypeMeta.60bed8d698467391d6105d01"),
        configuration: {
            verbose: false,
        },
        from: [],
        to: [],
    };
    const job = new Job(null, null);

    it ("should create a node type instance", async () => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = await createNodeType(nodeConfiguration, job);

        expect(node).toBeInstanceOf(DelayNode);
    });
});