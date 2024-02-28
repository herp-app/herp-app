import ConfigurationGenerator from "../../../../../../../test/ConfigurationGenerator";
import TestSetup from "../../../../../../../test/TestSetup";
import FormCollaborationResolver from "../../../../../../resolvers/FormCollaborationResolver";
import BaseCollection from "../../../../../fields/BaseCollection";
import ReferenceValue from "../../../../../fields/fields/ReferenceValue";
import Schema from "../../../../../schemas/Schema";
import Job from "../../../../../workflowsExecution/job/Job";
import Scope from "../../../../../workflowsExecution/scope/Scope";
import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration";
import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema";
import NodeTypeService from "../../NodeTypeService";
import ValueNode from "./ValueNode";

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

describe("Tests ValueNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("nodeTypeMeta.611a1662f66d33d7b937e69a'"),
        configuration: {
            schema: {
                text: ConfigurationGenerator.fields.fieldString(),
            },
            value: {
                text: "Hello World",
            }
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