import ConfigurationGenerator from "../../../../../../../test/ConfigurationGenerator";
import TestSetup from "../../../../../../../test/TestSetup";
import ReferenceValue from "../../../../../fields/fields/ReferenceValue";
import Schema from "../../../../../schemas/Schema";
import Job from "../../../../../workflowsExecution/job/Job";
import Scope from "../../../../../workflowsExecution/scope/Scope";
import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration";
import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema";
import NodeTypeService from "../../NodeTypeService";
import DebugNode from "./DebugNode";

// Mock Job Class
jest.mock('../../../../../workflowsExecution/job/Job', () => {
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

describe("Tests TriggerNodeType", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("nodeTypeMeta.60bebe3cbe2e9d6da93ce844'"),
        configuration: {},
        from: [],
        to: [],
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