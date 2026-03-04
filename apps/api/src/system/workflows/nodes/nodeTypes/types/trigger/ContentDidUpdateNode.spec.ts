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
const { default: ContentGenerator } = await import('../../../../../../../test/ContentGenerator.js');
const { default: TestSetup } = await import('../../../../../../../test/TestSetup.js');
const { default: Content } = await import('../../../../../content/Content.js');
const { default: BaseCollection } = await import('../../../../../fields/BaseCollection.js');
const { default: ReferenceValue } = await import('../../../../../fields/fields/ReferenceValue.js');
const { default: NodeConfiguration } = await import('../../../nodeConfiguration/NodeConfiguration.js');
const { default: NodeConfigurationSchema } = await import('../../../nodeConfiguration/NodeConfigurationSchema.js');
const { default: NodeTypeService } = await import('../../NodeTypeService.js');
const { default: ContentDidUpdateNode } = await import('./ContentDidUpdateNode.js');

describe.skip("Tests ContentDidUpdateNode", () => {
    const test = new TestSetup();
    let job: InstanceType<typeof Job>;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "trigger",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.61265a3fadae805b7bb9a852'"),
            configurationData: {
                entity: "Entity.60225caf44a0b4492923d4f3", // Ref to the user entity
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
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => ContentDidUpdateNode);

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

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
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

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: user, user}, {entity: new ReferenceValue(nodeConfigurationValues.data.configurationData.entity)});

        expect(output).toBeTruthy();
    });

    it("should not pass the onTriggerCheck on invalid data", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const role = test.createRole(ContentGenerator.users.role());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: role, user}, {entity: new ReferenceValue(nodeConfigurationValues.data.configurationData.entity)});

        expect(output).toBeFalsy();
    });


    it("should serialize job data", async () => {
        const userData = ContentGenerator.users.user();
        const user = test.createUser(userData);
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.convertJobData({content: user});

        expect(output).toMatch(JSON.stringify(userData));
    });

    it("should parse job data", async () => {
        const userData = test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        const output = await node.parseJobData(JSON.stringify({content: userData.getValuesSave()}));

        expect(output.content).toBeInstanceOf(Content);
    });


    it("should not pass the onTriggerCheck for specific user", async () => {
        const user = await test.createUser(ContentGenerator.users.user());
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            data: {
                ...nodeConfigurationValues.data,
                configurationData: {
                    ...nodeConfigurationValues.data.configurationData,
                    excludeTriggerBy: [user._hid.toString()],
                },
            }
        });

        const node = new ContentDidUpdateNode(nodeConfiguration, job);
        await node.onInit();
        node.scope = new Scope(null, null);

        const output = await node.onTriggerCheck({content: user, user}, {entity: new ReferenceValue(nodeConfigurationValues.data.configurationData.entity), excludeTriggerBy: [new ReferenceValue<"User">(user._hid)]});

        expect(output).toBeFalsy();
    });
});
