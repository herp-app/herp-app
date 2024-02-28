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
import FieldExtractorNode from "./FieldExtractorNode";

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

describe("Tests FieldExtractorNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("nodeTypeMeta.60bed8d698467391d6105d01'"),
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
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => FieldExtractorNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should extract a basecollection in separate fields", (done) => {
        const content = new Schema("content").load({
            text: ConfigurationGenerator.fields.fieldString(),
            number: ConfigurationGenerator.fields.fieldNumber(),
            boolean: ConfigurationGenerator.fields.fieldBoolean(),
        }).build({text: "Hello World", number: 42, boolean: false});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FieldExtractorNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        node.setInputData("data", content);

        expect(processSpy).toHaveBeenCalled();

        setTimeout(() => {
            const textOutput = node.getOutputData("text");
            expect(textOutput).toBeInstanceOf(BaseCollection);
            expect(textOutput.getValuesSave()).toMatchObject({text: "Hello World"});

            const numberOutput = node.getOutputData("number");
            expect(numberOutput).toBeInstanceOf(BaseCollection);
            expect(numberOutput.getValuesSave()).toMatchObject({number: 42});

            const booleanOutput = node.getOutputData("boolean");
            expect(booleanOutput).toBeInstanceOf(BaseCollection);
            expect(booleanOutput.getValuesSave()).toMatchObject({boolean: false});
            done();
        }, 100);
    });
});