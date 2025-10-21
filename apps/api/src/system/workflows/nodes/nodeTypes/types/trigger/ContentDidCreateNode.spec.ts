import ContentGenerator from "../../../../../../../test/ContentGenerator.js";
import TestSetup from "../../../../../../../test/TestSetup.js";
import FormCollaborationResolver from "../../../../../../resolvers/FormCollaborationResolver.js";
import Content from "../../../../../content/Content.js";
import BaseCollection from "../../../../../fields/BaseCollection.js";
import ReferenceValue from "../../../../../fields/fields/ReferenceValue.js";
import Job from "../../../../../workflowsExecution/job/Job.js";
import Scope from "../../../../../workflowsExecution/scope/Scope.js";
import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema.js";
import NodeTypeService from "../../NodeTypeService.js";
import ContentDidCreateNode from "./ContentDidCreateNode.js";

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

describe("Tests ContentDidCreateNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("NodeTypeMeta.61265a3fadae805b7bb9a852'"),
        configuration: {
            entity: "Entity.60225caf44a0b4492923d4f3", // Ref to the user entity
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
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => ContentDidCreateNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should only accept related entity content", (done) => {
        const user = test.createUser(ContentGenerator.users.user());

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidCreateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        node.setInputData("content", user);
        node.setInputData("user", user);
        node.onInit(); // Trigger manually. This method is called on the createNodeType fabric method

        expect(processSpy).toHaveBeenCalled();

        expect(Object.keys(node.metaData.staticInputs.content)).toEqual(expect.arrayContaining(["email", "password", "_hid"]));
        
        setTimeout(() => {
            const content = node.getOutputData("content");
            expect(content).toBeInstanceOf(BaseCollection);
            expect(content).toMatchObject(user);
            done();
        }, 100);
    });

    it("should pass the onTriggerCheck", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidCreateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: user, user}, {entity: new ReferenceValue(nodeConfigurationValues.configuration.entity)});

        expect(output).toBeTruthy();
    });

    it("should not pass the onTriggerCheck on invalid data", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const role = test.createRole(ContentGenerator.users.role());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidCreateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: role, user}, {entity: new ReferenceValue(nodeConfigurationValues.configuration.entity)});

        expect(output).toBeFalsy();
    });


    it("should serialize job data", async () => {
        const userData = ContentGenerator.users.user();
        const user = test.createUser(userData);
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidCreateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.convertJobData({content: user});

        expect(output).toMatch(JSON.stringify(userData));
    });

    it("should parse job data", async () => {
        const userData = test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidCreateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.parseJobData(JSON.stringify({content: userData.getValuesSave()}));

        expect(output.content).toBeInstanceOf(Content);
    });

    it("should not pass the onTriggerCheck for specific user", async () => {
        const user = await test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            configuration: {
                ...nodeConfigurationValues.configuration,
                excludeTriggerBy: [user._hid.toString()],
            }
        });
        
        const node = new ContentDidCreateNode(nodeConfiguration, job);
        await node.onInit();
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: user, user}, {entity: new ReferenceValue(nodeConfigurationValues.configuration.entity), excludeTriggerBy: [new ReferenceValue<"User">(user._hid)]});

        expect(output).toBeFalsy();
    });
});