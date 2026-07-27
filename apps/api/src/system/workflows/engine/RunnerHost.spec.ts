import type { IUser, IWorkflowNode } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun } from "./types.js";
import TestSetup from "../../../../test/TestSetup.js";
import WorkflowSchema from "../WorkflowSchema.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";

const USER_HID = "Content__system__users.60225da27a5b7d4bff0bf776";
const BUNDLE_HID = "Bundle.60225c7f7b6d3248e45a5f00";

describe("RunnerHost (claim loop, queue policy)", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        const user = test.createUser({
            _hid: USER_HID, type: "content", bundle: "system", entity: "users",
            email: "runner@test.local", roles: [],
        } as unknown as IUser);
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
        const user = test.createUser({
            _hid: USER_HID, type: "content", bundle: "system", entity: "users",
            email: "runner@test.local", roles: [],
        } as unknown as IUser);
        test.mocks.UserService.getUserById.mockResolvedValue(user);
    });
    afterEach(async () => { await test.afterEach(); });

    async function createQueuedJob(name: string): Promise<string> {
        const nodes: IWorkflowNode[] = [
            { id: "trigger", nodeType: "workflow/trigger/manual" },
            { id: "value1", nodeType: "workflow/utility/value", inputs: { ran: name } },
        ];
        const workflow = new WorkflowSchema().build({
            _hid: "Workflow.aaaaaaaaaaaaaaaaaaaaaaaa",
            type: "workflow",
            bundle: BUNDLE_HID,
            name: "queued",
            label: "Queued",
            concurrency: { policy: "queue" },
            nodes,
            edges: [{ from: "trigger", to: "value1" }],
        } as unknown as IWorkflow);

        const occurrence = { data: {}, actor: USER_HID };
        const context: IJobContext = {
            trigger: occurrence, nodes: { trigger: occurrence }, vars: {},
            workflow: { name: "queued" },
        };
        const triggerNodeRun: INodeRun = {
            nodeId: "trigger", nodeType: "workflow/trigger/manual", attempt: 1,
            status: "done", branch: "default", startedAt: new Date(), endedAt: new Date(), logs: [],
        };
        const job = await JobStore.getInstance().create({
            workflow: workflow.cloneValues(), context, triggerNodeRun,
            concurrencyKey: "shared", triggeredByHid: USER_HID,
        });
        return job._id;
    }

    it("drainOnce executes queue-policy jobs strictly sequentially and terminates", async () => {
        const firstId = await createQueuedJob("first");
        await new Promise(resolve => setTimeout(resolve, 5));
        const secondId = await createQueuedJob("second");

        await RunnerHost.getInstance().drainOnce();

        const first = await JobStore.getInstance().getById(firstId);
        const second = await JobStore.getInstance().getById(secondId);
        expect(first?.status).toBe("done");
        expect(second?.status).toBe("done");
        // Strict sequence: the younger sibling only started after the older finished.
        expect(second!.startedAt!.getTime()).toBeGreaterThanOrEqual(first!.endedAt!.getTime());
    });

    it("drainOnce terminates when a queued job stays blocked by a suspended sibling", async () => {
        const firstId = await createQueuedJob("first");
        await new Promise(resolve => setTimeout(resolve, 5));
        const secondId = await createQueuedJob("second");

        // Park the older sibling as suspended: it occupies the queue slot but
        // is not claimable — drainOnce must defer the younger one and stop.
        const claimed = await JobStore.getInstance().claimNext("blocker");
        expect(claimed?._id).toBe(firstId);
        await JobStore.getInstance().suspend(firstId, "blocker", {
            context: claimed!.context, nodeRuns: claimed!.nodeRuns,
            waitState: { nodeId: "value1", reason: "userTask" },
        });

        await RunnerHost.getInstance().drainOnce();

        expect((await JobStore.getInstance().getById(firstId))?.status).toBe("suspended");
        expect((await JobStore.getInstance().getById(secondId))?.status).toBe("pending");
    });
});
