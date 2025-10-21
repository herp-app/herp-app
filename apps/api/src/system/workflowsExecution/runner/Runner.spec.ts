import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import User from "../../user/User.js";
import HerpId from "../../utils/idProvider/IdProvider.js";
import NodeConfiguration from "../../workflows/nodes/nodeConfiguration/NodeConfiguration.js";
import NodeConfigurationSchema from "../../workflows/nodes/nodeConfiguration/NodeConfigurationSchema.js";
import * as NodeTypes from "../../workflows/nodes/nodeTypes/types.js";
import DebugNode from "../../workflows/nodes/nodeTypes/types/output/DebugNode.js";
import ContentDidUpdateNode from "../../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode.js";
import Job from "../job/Job.js";
import JobService from "../job/JobService.js";
import Runner from "../runner/Runner.js";
import RunnerService from "./RunnerService.js";


const jobSetStatusSpy = jest.fn();

// Mock Job Class
jest.mock('../job/Job', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          logError: jest.fn(),
          log: jest.fn(),
          getValuesSave: jest.fn(),
          setStatus: jobSetStatusSpy,
          status: "running",
        };
      })
    };
});

const scopeStartSpy = jest.fn();
const scopeFailSpy = jest.fn();

// Mock Runner Class
jest.mock('../scope/Scope', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          start: scopeStartSpy,
          init: jest.fn(),
          fail: scopeFailSpy,
          isDone: false,
        };
      })
    };
});


describe("Tests for Workflow Runner", () => {

    const test = new TestSetup();
    let user: User;

    const createNodeTypeImplementation = (nodeConfiguration: NodeConfiguration, job: Job) => {
        switch (nodeConfiguration.nodeReference.toString()) {
            case "NodeTypeMeta.60bebe3cbe2e9d6da93ce844":
                const debugNode = new DebugNode(nodeConfiguration, job);
                debugNode.onInit();
                return debugNode;
            case "NodeTypeMeta.60bd8989fbb09614608860b6":
                const contentDidUpdateNode = new ContentDidUpdateNode(nodeConfiguration, job);
                contentDidUpdateNode.onInit();
                return contentDidUpdateNode;
        }
    }; 

    beforeAll(async () => {
        await test.beforeAll();
        user = test.createUser(ContentGenerator.users.user());
    });

    beforeEach(async () => {
        await test.beforeEach();
        test.spy(NodeTypes, "createNodeType").mockImplementation(createNodeTypeImplementation);
        jobSetStatusSpy.mockClear();
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });

    it("should start a run", () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        const runner = new Runner([node1, node2], new Job(null, null));

        runner.start(node1._hid, {content: user});
        
        expect(scopeStartSpy).toHaveBeenCalledWith(node1._hid, {content: user});
    });

    it("should log a run with error as failed", () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        
        scopeStartSpy.mockImplementation(() => { 
            throw new Error("Failed scope run");
        });

        const job = new Job(null, null);
        const runner = new Runner([node1], job);

        runner.start(new HerpId("NodeTypeMeta.617a9f5fa7ba4ce6f542290e"), {content: user});
        
        expect(jobSetStatusSpy).toHaveBeenCalledWith("failed");
    });

    it("should answer if busy or not", () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        const runner = new Runner([node1, node2], new Job(null, null));

        runner.start(node1._hid, {content: user});
        
        expect(runner.isBusy).toBeTruthy();
    });

    it("should call runnerStatusUpdate on done calling", () => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();

        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        const runner = new Runner([node1, node2], new Job(null, null));

        runner.start(node1._hid, {content: user});

        expect(jobSetStatusSpy).toHaveBeenCalled();
    });

    it("should fail a run after timeout", (done) => {
        const workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        const node1 = new NodeConfigurationSchema().build(workflowConfiguration.scope[0]);
        const node2 = new NodeConfigurationSchema().build(workflowConfiguration.scope[1]);

        const job = new Job(null, null);
        const runner = new Runner([node1, node2], job, {timeout: 0.1});

        scopeStartSpy.mockImplementationOnce(async () => {
            await setTimeout(() => {

            }, 200);
        });

        runner.start(node1._hid, {content: user});
        
        setTimeout(() => {
            expect(scopeFailSpy).toHaveBeenCalled();
            expect(job.logError).toHaveBeenCalled();
            done();
        }, 150);
    });
});