import { jest } from '@jest/globals';
import type { IFieldBoolean } from "../../../fields/fields/FieldBoolean.js";
import type { IFieldString } from "../../../fields/fields/FieldString.js";
import type { IFieldUnknown } from "../../../fields/fields/FieldUnknown.js";
import type { ISchema } from "../../../schemas/ISchema.js";
import type Job from "../../../workflowsExecution/job/Job.js";
import type Scope from "../../../workflowsExecution/scope/Scope.js";
import type { IPortsData } from "../../IWorkflow.js";
import type { INodeConfiguration } from "../nodeConfiguration/NodeConfiguration.js";
import type NodeTypeMeta from "./NodeTypeMeta.js";

// Mock Job Class
jest.unstable_mockModule('../../../workflowsExecution/job/Job', () => {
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
jest.unstable_mockModule('../../../workflowsExecution/scope/Scope', () => {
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

const { default: ConfigurationGenerator } = await import("../../../../../test/ConfigurationGenerator.js");
const { default: TestSetup } = await import("../../../../../test/TestSetup.js");
const { default: BaseCollection } = await import("../../../fields/BaseCollection.js");
const { default: ReferenceValue } = await import("../../../fields/fields/ReferenceValue.js");
const { default: Schema } = await import("../../../schemas/Schema.js");
const { default: HerpId } = await import("../../../utils/idProvider/IdProvider.js");
const { default: Job } = await import("../../../workflowsExecution/job/Job.js");
const { default: Scope } = await import("../../../workflowsExecution/scope/Scope.js");
const { default: NodeConfiguration } = await import("../nodeConfiguration/NodeConfiguration.js");
const { default: NodeConfigurationSchema } = await import("../nodeConfiguration/NodeConfigurationSchema.js");
const { default: NodeType } = await import("./NodeType.js");
const { default: NodeTypeMetaSchema } = await import("./NodeTypeMetaSchema.js");
const { default: NodeTypeService } = await import("./NodeTypeService.js");


  let nodeTypeMeta: NodeTypeMeta;

// Create a NodeTest class sibling of abstract class NodeType
class NodeTest extends NodeType {
    public metaData: NodeTypeMeta = nodeTypeMeta;
    public async process(input: { data: any}, configuration: { verbose: boolean }): Promise<IPortsData | void> {
    }

  }

const nodeConfigurationValues: INodeConfiguration = {
    id: "testNode",
    positionAbsolute: { x: 0, y: 0 },
    type: "output",
    data: {
        nodeReference: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844'"), // id does not matter because of mocks
        configurationData: {},
    },
};

describe.skip("Tests NodeType", () => {

    const test = new TestSetup();
    let job: Job;

    beforeAll(async () => {
        await test.beforeAll();
        await NodeTypeService.getInstance().init();
        test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");

        nodeTypeMeta = new NodeTypeMetaSchema().build({
            _hid: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844',
            type: 'nodeTypeMeta',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            name: 'DebugNode',
            label: 'Outputs to the console',
            nodeType: 'output',
            configurationSchema: {
                verbose: {
                    type: 'field',
                    fieldType: 'boolean',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    name: 'verbose',
                    label: 'Verbose Output',
                    optional: true,
                    defaultValue: false,
                } as IFieldBoolean,
            },
            staticInputs: {
                text: {
                    type: 'field',
                    fieldType: 'string',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    name: 'text',
                    label: 'text',
                } as IFieldString,
                data: {
                    type: 'field',
                    fieldType: 'unknown',
                    bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                    name: 'data',
                    label: 'data',
                    optional: true,
                } as IFieldUnknown,
            },
        });
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => nodeTypeMeta);

        job = new Job(null, null);
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });




    it ("should create a node", async () => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

        const node = new NodeTest(nodeConfiguration, job);
        expect(node).toBeDefined;
        expect(node.isDone).toBeFalsy;
    });

    it("should run node", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);
        const nodeProcessSpy = jest.spyOn(node, "process");

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        node.setInputData("text", data);
        node.setInputData("data", data);

        setTimeout(() => {
            expect(node).toBeDefined();
            expect(nodeProcessSpy).toHaveBeenCalled();
            expect(node.isDone).toBeTruthy();
            expect(node.scope.checkDone).toHaveBeenCalled();
            done();
        }, 100);
    });

    it("should not run the node when not all data is available", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);
        const nodeProcessSpy = jest.spyOn(node, "process");

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        node.setInputData("data", data);

        setTimeout(() => {
            expect(node).toBeDefined();
            expect(nodeProcessSpy).not.toHaveBeenCalled();
            expect(node.isDone).toBeFalsy();
            expect(node.scope.checkDone).not.toHaveBeenCalled();
            done();
        }, 100);
    });

    it("should not run node with invalid input data", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);

        const data = new Schema("data").load({
            text2: ConfigurationGenerator.fields.fieldString(),
        }).build({text2: "Hello World"});

        expect.assertions(1);

        node.setInputData("text", data);

        setTimeout(() => {
            expect(job.logError).toHaveBeenCalled();
            done();
        }, 100);
    });

    it("should log error when sending input to not existing port", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);

        const data = new Schema("data").load({
            text2: ConfigurationGenerator.fields.fieldString(),
        }).build({text2: "Hello World"});

        expect.assertions(1);

        node.setInputData("panda", data);

        setTimeout(() => {
            expect(job.logError).toHaveBeenCalled();
            done();
        }, 100);
    });


    it("should run node only once", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);
        const nodeProcessSpy = jest.spyOn(node, "process");

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        node.setInputData("text", data);
        node.setInputData("data", data);

        node.setInputData("text", data);
        node.setInputData("data", data);

        node.setInputData("text", data);
        node.setInputData("data", data);

        setTimeout(() => {
            expect(nodeProcessSpy).toHaveBeenCalledTimes(1);
            expect(node.isDone).toBeTruthy();
            done();
        }, 100);
    });


    it("should request data via scope but without getting result", () => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            from: [
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "out",
                    destination: "text",
                }
            ]
        });
        const node = new NodeTest(nodeConfiguration, job);

        node.scope = new Scope(null, null);

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        // only send one of the fields, the other field should be requested!
        node.setInputData("data", data);

        expect(node.scope.requestDataFromNode).toHaveBeenCalledTimes(1);
        expect(node.scope.requestDataFromNode).toHaveBeenLastCalledWith(new HerpId("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"), "out", ["testNode"]);
        expect(node.isDone).toBeFalsy();
    });


    it("should request data via scope and getting result", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            from: [
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "out",
                    destination: "text",
                }
            ]
        });
        const node = new NodeTest(nodeConfiguration, job);
        const nodeProcessSpy = jest.spyOn(node, "process");

        const baseCollectionSchema = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        });

        const data = baseCollectionSchema.build({text: "Hello World"});
        const responseData = baseCollectionSchema.build({text: "Hello from the other node"});

        node.scope = new Scope(null, null);
        jest.spyOn(node.scope, "requestDataFromNode").mockImplementationOnce(() => responseData);

        // only send one of the fields, the other field should be requested!
        node.setInputData("data", data);

        expect(node.scope.requestDataFromNode).toHaveBeenCalledTimes(1);
        expect(node.scope.requestDataFromNode).toHaveBeenLastCalledWith(new HerpId("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"), "out", ["testNode"]);
        setTimeout(() => {
            expect(nodeProcessSpy).toHaveBeenCalledTimes(1);
            expect(node.isDone).toBeTruthy();
            done();
        }, 100);
    });


    it("should process node by asking for output data", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            from: [
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "out",
                    destination: "text",
                },
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "out",
                    destination: "data",
                },
            ],
            outputs: {
                text: {
                    text: {
                        type: 'field',
                        fieldType: 'string',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                        name: 'output',
                        label: 'output',
                    } as IFieldString,
                },
            },
        });


        const baseCollectionSchema = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        });

        const responseData = baseCollectionSchema.build({text: "Hello from the other node"});

        const node = new NodeTest(nodeConfiguration, job);
        const nodeProcessSpy = jest.spyOn(node, "process").mockImplementation(() => (Promise.resolve({text: responseData})));

        node.scope = new Scope(null, null);
        jest.spyOn(node.scope, "requestDataFromNode").mockImplementation(() => responseData);

        node.getOutputData("text");

        expect(node.scope.requestDataFromNode).toHaveBeenCalledTimes(2);
        setTimeout(() => {
            expect(nodeProcessSpy).toHaveBeenCalledTimes(1);
            expect(node.isDone).toBeTruthy();
            const outputData = node.getOutputData("text");
            expect(outputData).toBeInstanceOf(BaseCollection);
            expect(outputData.getValuesSave().text).toEqual("Hello from the other node");
            done();
        }, 100);
    });


    it("should process and send data to next node", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            to: [
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "outText",
                    destination: "input",
                }
            ],
            outputs: {
                outText: {
                    text: {
                        type: 'field',
                        fieldType: 'string',
                        bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                        name: 'output',
                        label: 'output',
                    } as IFieldString,
                },
            },
        });

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const node = new NodeTest(nodeConfiguration, job);
        const nodeProcessSpy = jest.spyOn(node, "process").mockImplementation(() => (Promise.resolve({outText: data})));

        node.scope = new Scope(null, null);

        node.setInputData("data", data);
        node.setInputData("text", data);

        setTimeout(() => {
            expect(nodeProcessSpy).toHaveBeenCalledTimes(1);
            expect(node.scope.sendDataToNode).toHaveBeenCalledTimes(1);
            expect(node.scope.sendDataToNode).toHaveBeenLastCalledWith(new HerpId("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"), "input", data, ["testNode"]);
            expect(node.isDone).toBeTruthy();
            done();
        }, 100);
    });


    it("should log error when processing is failing", (done) => {
        const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build({
            ...nodeConfigurationValues,
            to: [
                {
                    address: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                    source: "outText",
                    destination: "input",
                }
            ],
        });

        const data = new Schema("data").load({
            text: ConfigurationGenerator.fields.fieldString(),
        }).build({text: "Hello World"});

        const node = new NodeTest(nodeConfiguration, job);
        const nodeProcessSpy = jest.spyOn(node, "process").mockImplementation(async () => { throw new Error("Error"); });

        node.scope = new Scope(null, null);

        node.setInputData("data", data);
        node.setInputData("text", data);

        setTimeout(() => {
            expect(nodeProcessSpy).toHaveBeenCalledTimes(1);
            expect(job.logError).toHaveBeenCalled();
            done();
        }, 100);
    });


});
