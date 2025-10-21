import ConfigurationGenerator from "../../../../../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../../../../../test/TestSetup.js";
import FormCollaborationResolver from "../../../../../../resolvers/FormCollaborationResolver.js";
import ReferenceValue from "../../../../../fields/fields/ReferenceValue.js";
import Schema from "../../../../../schemas/Schema.js";
import Job from "../../../../../workflowsExecution/job/Job.js";
import Scope from "../../../../../workflowsExecution/scope/Scope.js";
import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema.js";
import NodeTypeService from "../../NodeTypeService.js";
import DelayNode from "./DelayNode.js";

// Mock Job Class
jest.mock('../../../../../workflowsExecution/job/Job', () => {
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
jest.mock('../../../../../workflowsExecution/scope/Scope', () => {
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

describe("Tests DelayNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("NodeTypeMeta.60bed8d698467391d6105d01'"),
        configuration: {
            delay: 500,
        },
        from: [],
        to: [],
    };

    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");
        test.spy(FormCollaborationResolver.getInstance(), "setValue");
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