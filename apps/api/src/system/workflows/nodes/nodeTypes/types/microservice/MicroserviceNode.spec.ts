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
import MicroserviceNode from "./MicroserviceNode.js";
import Axios from "axios";
import { IMicroservice } from "../../../../../microservices/Microservice.js";
import MicroserviceService from "../../../../../microservices/MicroserviceService.js";
import HerpId from "../../../../../utils/idProvider/IdProvider.js";
import BaseCollection from "../../../../../fields/BaseCollection.js";
import { not } from "joi";

// Mock Job Class
jest.mock('../../../../../workflowsExecution/job/Job', () => {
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
jest.mock('../../../../../workflowsExecution/scope/Scope', () => {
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

describe("Tests MicroserviceNode", () => {
    const test = new TestSetup();
    let job: Job;

    const microservice1: IMicroservice = {
        ...ConfigurationGenerator.microservices.microservice(),
        installed: true,
        endpoints: [
            {
                _hid: new HerpId("Document"),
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
        ]
    };

    const microservice2: IMicroservice = {
        ...ConfigurationGenerator.microservices.microservice(),
        installed: false,
        endpoints: [
            {
                _hid: new HerpId("Document"),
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
            name: "testNode",
            nodeReference: new ReferenceValue("NodeTypeMeta.61923fb7341d098c5ea2ede9'"),
            configuration: {
                microservice: new ReferenceValue(microservice1._hid),
                endpointId: microservice1.endpoints[0]._hid.toString(),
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
            configuration: {
                ...nodeConfigurationValues.configuration,
                configuration: {
                    text: "My custom text configuration",
                }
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
            configuration: {
                microservice: new ReferenceValue(microservice2._hid),
                endpointId: microservice2.endpoints[0]._hid.toString(),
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
            configuration: {
                microservice: new ReferenceValue(microservice1._hid),
                endpointId: microservice1.endpoints[0]._hid.toString(),
                configuration: {
                    text: "hello World",
                }
            },
        });

        const axiosMock = jest.spyOn(Axios, "post").mockImplementation(() => { throw new Error("Request failed"); });
        
        const node = new MicroserviceNode(nodeConfiguration, job);
        node.scope = new Scope(null, null);
        
        await node.onInit();

        node.setInputData("port1", content);

        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(axiosMock).toBeCalled();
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
            configuration: {
                ...nodeConfigurationValues.configuration,
                configuration: {
                    altText: 255,
                }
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