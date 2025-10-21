import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import User from "../../user/User.js";
import NodeConfiguration from "../../workflows/nodes/nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../workflows/nodes/nodeConfiguration/NodeConfigurationSchema.js";
import * as NodeTypes from "../../workflows/nodes/nodeTypes/types.js";
import DebugNode from "../../workflows/nodes/nodeTypes/types/output/DebugNode.js";
import ContentDidUpdateNode from "../../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode.js";
import Job from "../job/Job.js";
import Runner from "../runner/Runner.js";
import Scope from "./Scope.js";


// Mock Job Class
jest.mock('../job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
        };
      })
    };
});

describe("Test for Workflow Scope", () => {

    const test = new TestSetup();
    let user: User;

    const createNodeTypeImplementation = async(nodeConfiguration: NodeConfiguration, job: Job) => {
        switch (nodeConfiguration.nodeReference.toString()) {
            case "NodeTypeMeta.60bebe3cbe2e9d6da93ce844":
                const debugNode = new DebugNode(nodeConfiguration, job);
                await debugNode.onInit();
                return debugNode;
            case "NodeTypeMeta.60bd8989fbb09614608860b6":
                const contentDidUpdateNode = new ContentDidUpdateNode(nodeConfiguration, job);
                await contentDidUpdateNode.onInit();
                return contentDidUpdateNode;
        }
    }; 

    beforeAll(async () => {
        await test.beforeAll();
        user = test.createUser(ContentGenerator.users.user());
    });

    beforeEach(async () => {
        await test.beforeEach();
        test.spy(NodeTypes, "createNodeType").mockImplementation(async (nodeConfiguration: NodeConfiguration, job: Job) => {
            const node = await createNodeTypeImplementation(nodeConfiguration, job);
            return node;
        });
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });

    it("should run a scope", async () => {
        // ARRANGE

        // To access the generated node instances to spy on this block stores the nodes in a separate variable
        let nodeInstances = {};
        test.mocks.Object.createNodeType.mockImplementation(async (nodeConfiguration: NodeConfiguration, job: Job) => {
            const node = await createNodeTypeImplementation(nodeConfiguration, job);
            nodeInstances[node.nodeConfiguration.name] = node;
            return node;
        });

        // generate a example workflow
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        
        // create node configuration as a BaseCollection out of generated IValues the step before.
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);
        const callback = jest.fn();

        // initialize a new scope instance
        const scope = new Scope([node1, node2], new Job(null, null), callback);
        await scope.init();
        
        // applying necessary spies
        const sendDataToNodeSpy = jest.spyOn(scope, "sendDataToNode");
        const contentDidUpdateSpy = jest.spyOn(nodeInstances["trigger"], "setInputData");
        const debugNodeSpy = jest.spyOn(nodeInstances["logger"], "setInputData");

        // ACT
        // start the scope
        scope.start(node1._hid, {content:  user, user});

        // ASSERT
        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(scope).toBeInstanceOf(Scope);
                expect(sendDataToNodeSpy).toHaveBeenNthCalledWith(1, node1._hid, "content", user, ["root"]);
                expect(sendDataToNodeSpy).toHaveBeenNthCalledWith(2, node1._hid, "user", user, ["root"]);
                expect(sendDataToNodeSpy).toHaveBeenNthCalledWith(3, node2._hid, "data", user, ["root", "trigger"]);
                expect(contentDidUpdateSpy).toHaveBeenCalled();
                expect(debugNodeSpy).toHaveBeenCalled();
                expect(scope.isDone).toBeTruthy();
                expect(callback).toHaveBeenCalled();
                expect(scope.checkDone()).toBeTruthy();
                resolve();
            }, 100);
        });
    });


    it("should not start a scope without trigger node", async () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);
        const job = new Job(null, null);
        const scope = new Scope([node1, node2], job);
        await scope.init();

        scope.start(node2._hid, {content:  user});
        expect(job.logError).toHaveBeenCalled();
    });
    
    it("should not send data to a not existing node", async () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        const scope = new Scope([node2], new Job(null, null));
        await scope.init();

        expect.assertions(1);

        try {
            scope.start(node1._hid, {content:  user});
        } catch (e) {
            expect(e).toBeInstanceOf(Error);
        }
    });

    
    it("should request data from a node", async () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        let nodeInstances = {};
        test.mocks.Object.createNodeType.mockImplementation(async (nodeConfiguration: NodeConfiguration, job: Job) => {
            const node = await createNodeTypeImplementation(nodeConfiguration, job);
            nodeInstances[node.nodeConfiguration.name] = node;
            return node;
        });

        const scope = new Scope([node1, node2], new Job(null, null));
        await scope.init();

        const getOutputDataSpy = jest.spyOn(nodeInstances["trigger"], "getOutputData");
        const addCallPathSpy = jest.spyOn(nodeInstances["trigger"], "addCallPath");

        scope.requestDataFromNode(node1._hid, "content", ["trigger"]);

        expect(addCallPathSpy).toBeCalledWith(["trigger"]);
        expect(getOutputDataSpy).toBeCalledWith("content");
    });

    it("should fail the scope if onInit throws error", async () => {
        // To access the generated node instances to spy on this block stores the nodes in a separate variable
        let nodeInstances = {};
        test.mocks.Object.createNodeType.mockImplementation(async (nodeConfiguration: NodeConfiguration, job2: Job) => {
            const node = await createNodeTypeImplementation(nodeConfiguration, job2);
            // mock onInit to throw error for this test
            node.onInit = jest.fn().mockImplementation(async () => { throw new Error("Failed Processing"); });
            nodeInstances[node.nodeConfiguration.name] = node;
            return node;
        });

        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);
        const job = new Job(null, null);
        const callback = jest.fn();

        const scope = new Scope([node1, node2], job, callback);
        const scopeFailSpy = jest.spyOn(scope, "fail");

        await scope.init();
    
        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(job.logError).toHaveBeenCalled();
                expect(scopeFailSpy).toHaveBeenCalled();
                expect(scope.isDone).toBeTruthy();
                expect(scope.checkDone()).toBeTruthy();
                expect(callback).not.toHaveBeenCalled();
                resolve();
            }, 100);
        });
    });
});