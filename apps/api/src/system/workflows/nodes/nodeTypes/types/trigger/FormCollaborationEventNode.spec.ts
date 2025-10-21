import ConfigurationGenerator from "../../../../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../../../../test/ContentGenerator.js";
import TestSetup from "../../../../../../../test/TestSetup.js";
import FormCollaborationResolver from "../../../../../../resolvers/FormCollaborationResolver.js";
import Content from "../../../../../content/Content.js";
import BaseCollection from "../../../../../fields/BaseCollection.js";
import ReferenceValue from "../../../../../fields/fields/ReferenceValue.js";
import Schema from "../../../../../schemas/Schema.js";
import FormService from "../../../../../forms/FormService.js";
import User from "../../../../../user/User.js";
import Job from "../../../../../workflowsExecution/job/Job.js";
import Scope from "../../../../../workflowsExecution/scope/Scope.js";
import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema.js";
import NodeTypeService from "../../NodeTypeService.js";
import FormCollaborationEventNode from "./FormCollaborationEventNode.js";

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

describe("Tests FormCollaborationEventNode", () => {
    const test = new TestSetup();
    let job: Job;

    const nodeConfigurationValues: INodeConfiguration = {
        name: "testNode",
        nodeReference: new ReferenceValue("NodeTypeMeta.6111155fe791ec17d464df45"),
        configuration: {
            form: "Form.6135e6083239bb6ee38142c8", // Ref to the user edit form
        },
        from: [],
        to: [],
    };

    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");
        // test.spy(FormCollaborationResolver.getInstance(), "setValue");
        await FormService.getInstance().init();
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => FormCollaborationEventNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it("should only accept valid changed", (done) => {
        const user = test.createUser(ContentGenerator.users.user());

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");
        
        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: nodeConfigurationValues.configuration.form, collaborationId: "myCollaborationId"});

        node.onInit(); // Trigger manually. This method is called on the createNodeType fabric method
        node.setInputData("changed", user);
        node.setInputData("unchanged", user);
        node.setInputData("formId", formId);

        expect(processSpy).toHaveBeenCalled();

        setTimeout(() => {
            const changed = node.getOutputData("changed");
            expect(changed).toBeInstanceOf(BaseCollection);
            expect(changed).toMatchObject(user);
            done();
        }, 100);
    });

    it("should pass the onTriggerCheck", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: nodeConfigurationValues.configuration.form, collaborationId: "myCollaborationId"});

        const output = await node.onTriggerCheck({changed: user, formId}, {form: new ReferenceValue(nodeConfigurationValues.configuration.form)});

        expect(output).toBeTruthy();
    });

    it("should not pass the onTriggerCheck on invalid data", async () => {
        const role = test.createRole(ContentGenerator.users.role());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: "Form.6111155fe791ec17d464df45", collaborationId: "myCollaborationId"});


        const output = await node.onTriggerCheck({changed: role, formId}, {form: new ReferenceValue(nodeConfigurationValues.configuration.form)});

        expect(output).toBeFalsy();
    });


    it("should serialize job data", async () => {
        const userData = ContentGenerator.users.user();
        const user = test.createUser(userData);
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.convertJobData({changed: user});

        expect(output).toMatch(JSON.stringify(userData));
    });

    it("should parse job data", async () => {
        const userData = test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.parseJobData(JSON.stringify({changed: userData.getValuesSave(), formId: {formId: "Form.6135e6083239bb6ee38142c8", collaborationId: "myCollaborationId"}}));

        expect(output.changed).toBeInstanceOf(Content);
    });
});