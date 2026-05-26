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
const { default: ContentGenerator } = await import('../../../../../../../test/ContentGenerator.js');
const { default: TestSetup } = await import('../../../../../../../test/TestSetup.js');
const { default: FormCollaborationResolver } = await import('../../../../../../resolvers/FormCollaborationResolver.js');
const { default: Content } = await import('../../../../../content/Content.js');
const { default: BaseCollection } = await import('../../../../../fields/BaseCollection.js');
const { default: ReferenceValue } = await import('../../../../../fields/fields/ReferenceValue.js');
const { default: Schema } = await import('../../../../../schemas/Schema.js');
const { default: FormService } = await import('../../../../../forms/FormService.js');
const { default: User } = await import('../../../../../user/User.js');
const { default: NodeConfiguration } = await import('../../../nodeConfiguration/NodeConfiguration.js');
const { default: NodeConfigurationSchema } = await import('../../../nodeConfiguration/NodeConfigurationSchema.js');
const { default: NodeTypeService } = await import('../../NodeTypeService.js');
const { default: FormCollaborationEventNode } = await import('./FormCollaborationEventNode.js');

describe.skip("Tests FormCollaborationEventNode", () => {
    const test = new TestSetup();
    let job: InstanceType<typeof Job>;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "trigger",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.6111155fe791ec17d464df45"),
            configurationData: {
                form: "Form.6135e6083239bb6ee38142c8", // Ref to the user edit form
            },
        },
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

        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: nodeConfigurationValues.data.configurationData.form, collaborationId: "myCollaborationId"});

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

        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: nodeConfigurationValues.data.configurationData.form, collaborationId: "myCollaborationId"});

        const output = await node.onTriggerCheck({changed: user, formId}, {form: new ReferenceValue(nodeConfigurationValues.data.configurationData.form)});

        expect(output).toBeTruthy();
    });

    it("should not pass the onTriggerCheck on invalid data", async () => {
        const role = test.createRole(ContentGenerator.users.role());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FormCollaborationEventNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const formId = new Schema("formId").load(node.metaData.staticInputs.formId).build({formId: "Form.6111155fe791ec17d464df45", collaborationId: "myCollaborationId"});


        const output = await node.onTriggerCheck({changed: role, formId}, {form: new ReferenceValue(nodeConfigurationValues.data.configurationData.form)});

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
