import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import Role from "../user/Role.js";
import User from "../user/User.js";
import ContentDidUpdateNode from "../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode.js";
import WorkflowService from "../workflows/WorkflowService.js";
import JobService from "./job/JobService.js";
import RunnerService from "./runner/RunnerService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";

describe.skip("Tests for WorkflowTriggerService", () => {

    const test = new TestSetup();
    let user: User;
    let role: Role;
    test.addConfiguration({
        ...ConfigurationGenerator.workflows.debugOnUpdate(),
        name: "userUpdate",
    });

    test.addConfiguration({
        ...ConfigurationGenerator.workflows.debugOnUpdate({entity: "Entity.60225c9b8f3aa8490fd94884"}),
        name: "roleUpdate",
    });



    beforeAll(async () => {
        await test.beforeAll();
        WorkflowService.getInstance().init();
        role = test.createRole(ContentGenerator.users.role());
        user = test.createUser(ContentGenerator.users.user());
    });
    beforeEach(async () => {
        await test.beforeEach();
        test.spy(JobService.getInstance(), "createJob").mockImplementation(() => {});
    });
    afterAll(async () => {
        await test.afterAll();
    });
    afterEach(async () => {
        await test.afterEach();
    });


    it ("should trigger all workflows with the same TriggerNode", async () => {
        test.spy(RunnerService.getInstance(), "execute").mockResolvedValue({});
        await WorkflowTriggerService.getInstance().trigger(ContentDidUpdateNode, {content: user, user}, user);
        
        expect(test.mocks.JobService.createJob).toHaveBeenCalledTimes(1);
        expect(test.mocks.RunnerService.execute).toHaveBeenCalled();
    });
});