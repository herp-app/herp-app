import { jest } from '@jest/globals';
import type Job from "../../../../../workflowsExecution/job/Job.js";
import type Scope from "../../../../../workflowsExecution/scope/Scope.js";
import type { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";
import type { IMicroservice } from "../../../../../microservices/Microservice.js";

// Mock Job Class
jest.unstable_mockModule('../../../../../workflowsExecution/job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn().mockResolvedValue(Promise.resolve()),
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
          fail: jest.fn(),
        };
      })
    };
  });

const { default: ConfigurationGenerator } = await import("../../../../../../../test/ConfigurationGenerator.js");
const { default: TestSetup } = await import("../../../../../../../test/TestSetup.js");
const { default: FormCollaborationResolver } = await import("../../../../../../resolvers/FormCollaborationResolver.js");
const { default: ReferenceValue } = await import("../../../../../fields/fields/ReferenceValue.js");
const { default: Schema } = await import("../../../../../schemas/Schema.js");
const { default: Job } = await import("../../../../../workflowsExecution/job/Job.js");
const { default: Scope } = await import("../../../../../workflowsExecution/scope/Scope.js");
const { default: NodeConfiguration } = await import("../../../nodeConfiguration/NodeConfiguration.js");
const { default: NodeConfigurationSchema } = await import("../../../nodeConfiguration/NodeConfigurationSchema.js");
const { default: NodeTypeService } = await import("../../NodeTypeService.js");
const { default: MicroserviceNode } = await import("./MicroserviceNode.js");
const { default: Axios } = await import("axios");
const { default: MicroserviceService } = await import("../../../../../microservices/MicroserviceService.js");
const { default: BaseCollection } = await import("../../../../../fields/BaseCollection.js");

describe.skip("Tests MicroserviceNode", () => {
    const test = new TestSetup();
    let job: Job;

    const microservice1: IMicroservice = {
        ...ConfigurationGenerator.microservices.microservice(),
        installed: true,
        endpoints: [
            {
                node: {
                    path: "/do",
                    timeout: 800,
                    inputs: {
                        port1: {
                            field: ConfigurationGenerator.fields.fieldString(),
                        },
                    },
                    outputs: {
                        portOut: {
                            field: ConfigurationGenerator.fields.fieldNumber(),
                        },
                    },
                    configuration: {
                        text: ConfigurationGenerator.fields.fieldString(),
                    },
                }
            }
        ]
    };

    const microservice2: IMicroservice = {
        ...ConfigurationGenerator.microservices.microservice(),
        installed: false,
        endpoints: [
            {
                node: {
                    path: "/do",
                    inputs: {
                        port1: {
                            field: ConfigurationGenerator.fields.fieldString(),
                        },
                    },
                    outputs: {
                        portOut: {
                            field: ConfigurationGenerator.fields.fieldNumber(),
                        },
                    }
                }
            }
        ]
    };

    let nodeConfigurationValues: INodeConfiguration;

    beforeAll(async () => {
        test.addConfiguration(microservice1);
        test.addConfiguration(microservice2);
        await test.beforeAll();
        await MicroserviceService.getInstance().init();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");


        nodeConfigurationValues = {
            id: "testNode",
            positionAbsolute: { x: 0, y: 0 },
            type: "service",
            data: {
                nodeReference: new ReferenceValue("NodeTypeMeta.61923fb7341d098c5ea2ede9'"),
                configurationData: {
                    microservice: new ReferenceValue(microservice1._hid),
                    endpointId: "endpoint-0",
                },
            },
            from: [],
            to: [{
                address: new ReferenceValue("NodeTypeMeta.61923fb7341d098c5ea2edef"),
                source: "portOut",
                destination: "content",
            }],
        };
    });

    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => MicroserviceNode);

        job = new Job(null, null);
    });

    afterAll(async () => {
        await test.afterAll();
    });

    afterEach(async () => {
        await test.afterEach();
    });


    it ("should call a endpoint and sends response as output to another node", async () => {
        const content = new Schema("port1").load({
            field: ConfigurationGenerator.fields.fieldString(),
        }).build({field: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            data: {
                ...nodeConfigurationValues.data,
                configurationData: {
                    ...nodeConfigurationValues.data.configurationData,
                    configuration: {
                        text: "My custom text configuration",
                    }
                },
            }
        });

        const node = new MicroserviceNode(nodeConfiguration, job);
        await node.onInit();
        node.scope = new Scope(null, null);

        const processSpy = jest.spyOn(node, "process");
        const sendOutputSpy = jest.spyOn(node.scope, "sendDataToNode");

        const axiosMock = jest.spyOn(Axios, "post").mockImplementation(() => (Promise.resolve({data: {portOut: {field: 42}}})));

        node.setInputData("port1", content);

        expect(processSpy).toHaveBeenCalled();

        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(axiosMock).toHaveBeenCalled();
                expect(axiosMock.mock.calls[0][2].timeout).toEqual(800);
                expect(sendOutputSpy).toHaveBeenCalled();
                expect(sendOutputSpy.mock.calls[0][2]).toBeInstanceOf(BaseCollection);
                axiosMock.mockClear();
                resolve();
            }, 100);
        });
    });


    it("should not process a not installed microservice", async () => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            data: {
                ...nodeConfigurationValues.data,
                configurationData: {
                    microservice: new ReferenceValue(microservice2._hid),
                    endpointId: "endpoint-0",
                },
            },
        });

        const node = new MicroserviceNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        expect.assertions(2);

        try {
            await node.onInit();
        } catch (e) {
            expect(job.logError).toHaveBeenCalled();
            expect(e).toBeInstanceOf(Error);
        }
    });


    it("should fail when microserivce is not available", async () => {
        const content = new Schema("port1").load({
            field: ConfigurationGenerator.fields.fieldString(),
        }).build({field: "Hello World"});


        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            data: {
                ...nodeConfigurationValues.data,
                configurationData: {
                    microservice: new ReferenceValue(microservice1._hid),
                    endpointId: "endpoint-0",
                    configuration: {
                        text: "hello World",
                    }
                },
            },
        });

        const axiosMock = jest.spyOn(Axios, "post").mockImplementation(() => { throw new Error("Request failed"); });

        const node = new MicroserviceNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);

        await node.onInit();

        node.setInputData("port1", content);

        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(axiosMock).toHaveBeenCalled();
                expect(job.logError).toHaveBeenCalled();
                expect(node.isDone).toBeTruthy();
                resolve();
            }, 100);
        });

    });


    it("should not process when configuration is not valid", async () => {
        const content = new Schema("port1").load({
            field: ConfigurationGenerator.fields.fieldString(),
        }).build({field: "Hello World"});

        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            data: {
                ...nodeConfigurationValues.data,
                configurationData: {
                    ...nodeConfigurationValues.data.configurationData,
                    configuration: {
                        altText: 255,
                    }
                },
            }
        });

        const node = new MicroserviceNode(nodeConfiguration, job);
        await node.onInit();
        node.scope = new Scope(null, null);

        node.setInputData("port1", content);

        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(job.logError).toHaveBeenCalled();
                resolve();
            }, 100);
        });

    });


});
