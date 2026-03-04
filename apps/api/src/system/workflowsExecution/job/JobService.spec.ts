import TestSetup from "../../../../test/TestSetup.js";
import JobService from "./JobService.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import WorkflowSchema from "../../workflows/WorkflowSchemas.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentDidUpdateNode from "../../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode.js";
import Job from "./Job.js";
import User from "../../user/User.js";
import Workflow, { type IWorkflow } from "../../workflows/Workflow.js";
import TriggerNodeType from "../../workflows/nodes/nodeTypes/TriggerNodeType.js";


describe.skip("Tests JobService", () => {


    const test = new TestSetup();
    let user: User;
    let workflowConfiguration: IWorkflow;
    let workflow: Workflow;
    let triggerNode: TriggerNodeType;
        

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        await JobService.getInstance().init();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        user = test.createUser(ContentGenerator.users.user());
        workflowConfiguration = ConfigurationGenerator.workflows.debugOnUpdate();
        workflow = new WorkflowSchema().build(workflowConfiguration);
        triggerNode = new ContentDidUpdateNode(workflow.scope[0], null);
    });

    afterEach(async () => {
        await test.afterEach();
    });

    it('smoke test', () => {
        expect(JobService.getInstance()).toBeInstanceOf(JobService);
    });

    it("should create a new job", async () => {
        const jobService = JobService.getInstance();
        const job = await jobService.createJob(workflow, user, triggerNode, {content: user});

        expect(job).toBeInstanceOf(Job);
        expect(job.workflowId.toString()).toEqual(workflow._hid.toString());
        expect(job.status).toEqual("pending");
        expect(job.jobData).toEqual(JSON.stringify({content: user.getValuesSave()}));
    });

    it("should update a Job", async () => {
        const jobService = JobService.getInstance();

        const job = await jobService.createJob(workflow, user, triggerNode, {content: user});

        const changes = job.schema.build({...job.getValuesSave(), priority: 4});

        await jobService.updateJob(changes);

        const pendingJobs = await jobService.getAllPendingJobs();

        expect(pendingJobs).toHaveLength(1);
        expect(pendingJobs[0]).toBeInstanceOf(Job);
        expect(pendingJobs[0].priority).toEqual(4);
    });

});