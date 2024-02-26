import ConfigurationGenerator from "../../../test/ConfigurationGenerator";
import ContentGenerator from "../../../test/ContentGenerator";
import TestSetup from "../../../test/TestSetup";
import Role from "../user/Role";
import User from "../user/User";
import ContentDidUpdateNode from "../workflows/nodes/nodeTypes/types/trigger/ContentDidUpdateNode";
import WorkflowService from "../workflows/WorkflowService";
import JobService from "./job/JobService";
import RunnerService from "./runner/RunnerService";
import WorkflowTriggerService from "./WorkflowTriggerService";

describe("Tests for WorkflowTriggerService", () => {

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
        expect(test.mocks.RunnerService.execute).toBeCalled();
    });
});