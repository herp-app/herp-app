import ConfigurationGenerator from "../../../../test/ConfigurationGenerator";
import ContentGenerator from "../../../../test/ContentGenerator";
import TestSetup from "../../../../test/TestSetup";
import User from "../../user/User";
import NodeTypeService from "../../workflows/nodes/nodeTypes/NodeTypeService";
import ContentDidUpdateNode from "../../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode";
import DelayNode from "../../workflows/nodes/nodeTypes/types/utility/DelayNode";
import WorkflowService from "../../workflows/WorkflowService";
import JobService from "../job/JobService";
import RunnerService from "./RunnerService";

const runnerStartSpy = jest.fn();
const jobSetStatusSpy = jest.fn();

jest.mock('./Runner', () => {
    return {
      default: jest.fn().mockImplementation(() => {
        return {
          start: runnerStartSpy,
          isBusy: false,
          job: {
              setStatus: jobSetStatusSpy,
          },
          init: jest.fn(),
        };
      })
    };
});

// @ts-ignore
RunnerService.getInstance = jest.fn().mockImplementation(() => { return new RunnerService(); });

describe("Tests for Workflow Runner", () => {

    const test = new TestSetup();
    let user: User;

    beforeAll(async () => {
        test.addConfiguration({
            ...ConfigurationGenerator.workflows.debugOnUpdate(),
            name: "userUpdate",
        });
        await test.beforeAll();
        await WorkflowService.getInstance().init();

        user = test.createUser(ContentGenerator.users.user());
    });

    beforeEach(async () => {
        await test.beforeEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });

    it('smoke test', () => {
        expect(RunnerService.getInstance()).toBeInstanceOf(RunnerService);
    });

    it("should start a run", async () => {
        const runnerService = RunnerService.getInstance();
        const workflows = WorkflowService.getInstance().getWorkflows();
        const job = await JobService.getInstance().createJob(workflows.data[0], user, new ContentDidUpdateNode(null, null), {content: user});

        test.spy(JobService.getInstance(), "getAllPendingJobs").mockImplementation(() => Promise.resolve([job]));

        runnerService.execute();
        
        return new Promise<void>((resolve) => {
            setTimeout(() => {
                expect(runnerStartSpy).toHaveBeenCalled();
                expect(jobSetStatusSpy).toHaveBeenCalledWith("running");
                resolve();
            }, 100);
        });
    });

    it("should fail a run when not triggered correctly", async () => {
        const runnerService = RunnerService.getInstance();
        const workflows = WorkflowService.getInstance().getWorkflows();
        const job = await JobService.getInstance().createJob(workflows.data[0], user, new ContentDidUpdateNode(null, null), {content: user});

        test.spy(NodeTypeService.getInstance(), "buildNodeTypeInstance").mockImplementationOnce(() => Promise.resolve(new DelayNode(null, null)));
        test.spy(JobService.getInstance(), "getAllPendingJobs").mockImplementation(() => Promise.resolve([job]));

        const jobLogErrorSpy = jest.spyOn(job, "logError");
        const jobSetStatusSpy2 = jest.spyOn(job, "setStatus");

        runnerService.execute();

        return new Promise<void>((resolve) => {
            setTimeout(() => {            
                expect(jobLogErrorSpy).toHaveBeenCalled();
                expect(jobSetStatusSpy2).toHaveBeenCalledWith("failed");
                resolve();
            }, 100);
        });

    });

});