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
const { default: TestSetup } = await import('../../../../../../../test/TestSetup.js');
const { default: ReferenceValue } = await import('../../../../../fields/fields/ReferenceValue.js');
const { default: Schema } = await import('../../../../../schemas/Schema.js');
const { default: NodeConfiguration } = await import('../../../nodeConfiguration/NodeConfiguration.js');
const { default: NodeConfigurationSchema } = await import('../../../nodeConfiguration/NodeConfigurationSchema.js');
const { default: NodeTypeService } = await import('../../NodeTypeService.js');
const { default: FetchNode } = await import('./FetchNode.js');
const Axios = await import('axios');

describe.skip("Tests FetchNode", () => {
    const test = new TestSetup();
    let job: InstanceType<typeof Job>;

    const nodeConfigurationValues: INodeConfiguration = {
        id: "testNode",
        positionAbsolute: { x: 0, y: 0 },
        type: "action",
        data: {
            nodeReference: new ReferenceValue("NodeTypeMeta.611a1662f66d33d7b937e69a'"),
            configurationData: {
                url: "http://localhost/endpoint"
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
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => FetchNode);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should send a input to a remote endpoint as a post request", (done) => {
        const content = new Schema("content").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new FetchNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        const processSpy = jest.spyOn(node, "process");

        const axiosMock = jest.spyOn(Axios.default, "post").mockImplementation(() => (Promise.resolve({})));

        node.setInputData("data", content);

        expect(processSpy).toHaveBeenCalled();
        setTimeout(() => {
            expect(axiosMock).toHaveBeenCalledWith("http://localhost/endpoint", {body: JSON.stringify(content.getValuesSave()), method: "POST"});
            done();
        }, 100);
    });
});
