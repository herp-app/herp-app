import type { IUser, IWorkflowNode, WorkflowPriority } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { IJobCause } from "../../utils/jobCause.js";
import TestSetup from "../../../../test/TestSetup.js";
import WorkflowSchema from "../WorkflowSchema.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import Engine from "./Engine.js";
import UserService from "../../user/UserService.js";
import { currentJobCause } from "../../utils/jobCause.js";

/**
 * @file Specs of the embedded runner: queue-policy jobs run one after the other, and the priority
 * of jobs. Background jobs never take the last runner slot, a normal job runs in it, a job runs
 * as its own cause (what it writes or starts knows it), and a normal job waiting for an older
 * background job of its key lends it its priority.
 */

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

    describe("priority", () => {
        /** Executions the spec holds open, so the claimed jobs keep their runner slots. */
        let releases: Array<() => void> = [];
        let causes: Array<{ job: string; cause: IJobCause | undefined }> = [];

        beforeEach(() => {
            releases = [];
            causes = [];
            test.spy(Engine.getInstance(), "executeJob").mockImplementation(async (job: IWorkflowJobRecord) => {
                causes.push({ job: job._id, cause: currentJobCause() });
                await new Promise<void>(resolve => releases.push(resolve));
            });
        });
        afterEach(async () => {
            for (const release of releases) { release(); }
            // Let the released executions leave their slots before the next spec.
            await new Promise(resolve => setTimeout(resolve, 20));
        });

        async function createJob(priority: WorkflowPriority, concurrencyKey?: string): Promise<string> {
            const workflow = new WorkflowSchema().build({
                _hid: "Workflow.bbbbbbbbbbbbbbbbbbbbbbbb",
                type: "workflow",
                bundle: BUNDLE_HID,
                name: "prioritized",
                label: "Prioritized",
                ...(concurrencyKey ? { concurrency: { policy: "queue" } } : {}),
                nodes: [{ id: "trigger", nodeType: "workflow/trigger/manual" }],
                edges: [],
            } as unknown as IWorkflow);
            const occurrence = { data: {}, actor: USER_HID };
            const job = await JobStore.getInstance().create({
                workflow: workflow.cloneValues(),
                context: { trigger: occurrence, nodes: { trigger: occurrence }, vars: {}, workflow: { name: "prioritized" } },
                triggerNodeRun: {
                    nodeId: "trigger", nodeType: "workflow/trigger/manual", attempt: 1,
                    status: "done", branch: "default", startedAt: new Date(), endedAt: new Date(), logs: [],
                },
                concurrencyKey, triggeredByHid: USER_HID, priority,
            });
            // Distinct creation times: the claim order is the age.
            await new Promise(resolve => setTimeout(resolve, 3));
            return job._id;
        }

        const statusOf = async (id: string) => (await JobStore.getInstance().getById(id))?.status;

        it("never gives background jobs the last slot, and runs a normal job in it", async () => {
            const background: string[] = [];
            for (let i = 0; i < 5; i++) { background.push(await createJob("background")); }

            await RunnerHost.getInstance().runPending();
            expect(await Promise.all(background.map(statusOf))).toEqual(["running", "running", "running", "pending", "pending"]);

            const normal = await createJob("normal");
            await RunnerHost.getInstance().runPending();
            expect(await statusOf(normal)).toBe("running");
            expect(await Promise.all(background.slice(3).map(statusOf))).toEqual(["pending", "pending"]);
        });

        it("runs a job as its own cause: what it writes or starts knows the job and its priority", async () => {
            const background = await createJob("background");
            const normal = await createJob("normal");

            await RunnerHost.getInstance().runPending();
            expect(causes).toEqual(expect.arrayContaining([
                { job: background, cause: { job: background, background: true } },
                { job: normal, cause: { job: normal, background: false } },
            ]));
            expect(currentJobCause()).toBeUndefined();
        });

        it("lends a waiting normal job's priority to the older background job of its key it waits for", async () => {
            for (let i = 0; i < 3; i++) { await createJob("background"); }
            const older = await createJob("background", "Content.A");
            const younger = await createJob("normal", "Content.A");

            await RunnerHost.getInstance().runPending();
            // The background slots are taken, yet the older job runs: it holds up a normal one.
            expect(await statusOf(older)).toBe("running");
            expect((await JobStore.getInstance().getById(older))?.priority).toBe("normal");
            expect(await statusOf(younger)).toBe("pending");
        });
    });
});
