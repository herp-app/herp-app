import type { IWorkflow } from "../Workflow.js";
import type Workflow from "../Workflow.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import EventLogService from "../../eventLogs/EventLogService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import type { IUser } from "herp-types";
import type { IJobCause } from "../../utils/jobCause.js";
import { runWithJobCause } from "../../utils/jobCause.js";

/**
 * @file Specs of WorkflowTriggerService: content events start the jobs of matching content triggers
 * (not for a write that asked for no workflow triggers), the concurrency policies (coalesce: a
 * start joins the waiting run of its key from the same trigger), the priority of a job (from its
 * workflow, or inherited from the background job that caused it), disabled workflows and the
 * manual starts with their permission gates.
 */

const ACTOR = "Content__system__users.60225da27a5b7d4bff0bf776";

/** The trigger handler runs detached from the emit call stack — give the
 *  microtask/promise chain a moment to settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 250));

describe("WorkflowTriggerService (content events → jobs)", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "trg" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        // The entity-binding write gate verifies contentEvent entity names —
        // the "orders" entity the triggers below listen on has to exist.
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "orders",
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
        WorkflowTriggerService.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    async function createWorkflow(extra: Partial<IWorkflow>): Promise<Workflow> {
        return WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `trgwf${counter++}`,
            label: "Trigger spec",
            nodes: [
                { id: "t1", nodeType: "workflow/trigger/contentEvent", config: { entity: "orders", actions: ["create"] } },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { hid: "{{context(trigger:contentHid)}}" } },
            ],
            edges: [{ from: "t1", to: "v1" }],
            ...extra,
        } as unknown as IWorkflow, "test");
    }

    /** A content create, optionally written by a running job (its cause). */
    function emitContentCreate(entity: string, contentHid: string, cause?: IJobCause) {
        EventLogService.getInstance().emit({
            source: ["content", "trg", entity, contentHid],
            action: "create",
            name: "content:create",
            payload: {
                content: contentHid,
                data: { after: { _hid: contentHid, amount: 5 }, actor: ACTOR, ...(cause ? { cause } : {}) },
            },
        });
    }

    const jobsOf = (workflow: Workflow) => JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });

    it("creates a job for a matching content event, seeded with the occurrence", async () => {
        const workflow = await createWorkflow({});
        emitContentCreate("orders", "Content__trg__orders.1");
        await settle();

        const jobs = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(jobs).toHaveLength(1);
        expect(jobs[0].status).toBe("pending");
        expect(jobs[0].context.trigger.action).toBe("create");
        expect(jobs[0].context.trigger.contentHid).toBe("Content__trg__orders.1");
        expect(jobs[0].triggeredByHid).toBe(ACTOR);
        expect(jobs[0].nodeRuns[0]).toMatchObject({ nodeId: "t1", status: "done" });
    });

    it("ignores events of other entities and actions", async () => {
        const workflow = await createWorkflow({});
        emitContentCreate("invoices", "Content__trg__invoices.1");
        EventLogService.getInstance().emit({
            source: ["content", "trg", "orders", "Content__trg__orders.2"],
            action: "update",
            name: "content:update",
            payload: { content: "Content__trg__orders.2", data: { actor: ACTOR } },
        });
        await settle();

        expect(await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() })).toHaveLength(0);
    });

    it("starts no job for a write that asked for no workflow triggers", async () => {
        const workflow = await createWorkflow({});
        EventLogService.getInstance().emit({
            source: ["content", "trg", "orders", "Content__trg__orders.3"],
            action: "create",
            name: "content:create",
            payload: {
                content: "Content__trg__orders.3",
                data: { after: { _hid: "Content__trg__orders.3", amount: 5 }, actor: ACTOR, skipWorkflowTriggering: true },
            },
        });
        emitContentCreate("orders", "Content__trg__orders.4");
        await settle();

        const jobs = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(jobs.map((job) => job.context.trigger.contentHid)).toEqual(["Content__trg__orders.4"]);
    });

    it("drop policy discards new triggers while a job is active", async () => {
        const workflow = await createWorkflow({
            concurrency: { policy: "drop", key: "{{context(trigger:contentHid)}}" },
        });
        emitContentCreate("orders", "Content__trg__orders.7");
        await settle();
        emitContentCreate("orders", "Content__trg__orders.7"); // same key → dropped
        emitContentCreate("orders", "Content__trg__orders.8"); // other key → created
        await settle();

        const jobs = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(jobs).toHaveLength(2);
        const keys = jobs.map(j => j.concurrencyKey).sort();
        expect(keys).toEqual(["Content__trg__orders.7", "Content__trg__orders.8"]);
    });

    it("cancelRunning policy requests cancellation of active siblings", async () => {
        const workflow = await createWorkflow({
            concurrency: { policy: "cancelRunning" },
        });
        emitContentCreate("orders", "Content__trg__orders.10");
        await settle();
        emitContentCreate("orders", "Content__trg__orders.11");
        // The cancel cascade into user tasks runs before the insert and outlasts one settle.
        await new Promise(resolve => setTimeout(resolve, 2000));

        const jobs = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(jobs).toHaveLength(2);
        const oldest = jobs.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
        expect(oldest.cancellationRequested).toBe(true);
    });

    it("disabled workflows ignore matching content events", async () => {
        const workflow = await createWorkflow({ disabled: true });
        emitContentCreate("orders", "Content__trg__orders.9");
        await settle();

        expect(await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() })).toHaveLength(0);
    });

    it("disabled workflows reject manual starts", async () => {
        const workflow = await createWorkflow({
            disabled: true,
            nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }],
            edges: [],
        });
        await expect(WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: ACTOR,
        })).rejects.toThrow(/is disabled/);
    });

    it("manual trigger requires a manual trigger node", async () => {
        const workflow = await createWorkflow({});
        await expect(WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: ACTOR,
        })).rejects.toThrow(/no manual trigger/);
    });

    it("the execute permission gates the manual trigger endpoint", async () => {
        const workflow = await createWorkflow({
            nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }],
            edges: [],
        });
        const user = test.createUser({
            _hid: ACTOR, type: "content", bundle: "system", entity: "users",
            email: "noperm@test.local", roles: [],
        } as unknown as IUser);

        await expect(WorkflowResolver.getInstance().triggerWorkflow(
            workflow._hid.toString(), undefined, user,
        )).rejects.toThrow();

        // The gate rejected before any job was created.
        expect(await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() })).toHaveLength(0);
    });

    it("cancelRunning cascades open user tasks of the cancelled sibling", async () => {
        const workflow = await createWorkflow({
            concurrency: { policy: "cancelRunning" },
            nodes: [
                { id: "t1", nodeType: "workflow/trigger/contentEvent", config: { entity: "orders", actions: ["create"] } },
                {
                    id: "ask1", nodeType: "workflow/data/askUser",
                    config: { formSchema: { note: { type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", name: "note", label: "Note" } } },
                    inputs: { title: "Check order", assigneeRole: "Content__system__roles.eeeeeeeeeeeeeeeeeeeeeeee" },
                },
            ],
            edges: [{ from: "t1", to: "ask1" }],
        });

        emitContentCreate("orders", "Content__trg__orders.20");
        await settle();
        // First job runs into the ask node and suspends with an open task.
        const { default: RunnerHost } = await import("./RunnerHost.js");
        const { default: UserService } = await import("../../user/UserService.js");
        const { default: ContentGenerator } = await import("../../../../test/ContentGenerator.js");
        const jobUser = test.createUser(ContentGenerator.users.user());
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(jobUser);
        await RunnerHost.getInstance().drainOnce();

        const [firstJob] = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });
        expect(firstJob.status).toBe("suspended");
        const { default: WorkflowTaskService } = await import("../tasks/WorkflowTaskService.js");
        const [openTask] = await WorkflowTaskService.getInstance().listForJob(firstJob._id);
        expect(openTask.status).toBe("open");

        // Second trigger: cancelRunning cancels the sibling AND its task.
        emitContentCreate("orders", "Content__trg__orders.21");
        await settle();
        expect((await JobStore.getInstance().getById(firstJob._id))?.status).toBe("cancelled");
        const [cancelledTask] = await WorkflowTaskService.getInstance().listForJob(firstJob._id);
        expect(cancelledTask.status).toBe("cancelled");
    });

    it("cancelJob requires the Workflow update permission", async () => {
        const workflow = await createWorkflow({});
        emitContentCreate("orders", "Content__trg__orders.99");
        await settle();
        const [job] = await JobStore.getInstance().list({ workflowHid: workflow._hid.toString() });

        const user = test.createUser({
            _hid: ACTOR, type: "content", bundle: "system", entity: "users",
            email: "nocancel@test.local", roles: [],
        } as unknown as IUser);

        await expect(WorkflowResolver.getInstance().cancelJob(user, job._id)).rejects.toThrow();
        expect((await JobStore.getInstance().getById(job._id))?.status).toBe("pending");
    });

    it("manual trigger creates a pending job carrying the payload", async () => {
        const workflow = await createWorkflow({
            nodes: [
                { id: "m1", nodeType: "workflow/trigger/manual" },
                { id: "v1", nodeType: "workflow/utility/value", inputs: { amount: "{{context(trigger:data/amount)}}" } },
            ],
            edges: [{ from: "m1", to: "v1" }],
        });

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow, userHid: ACTOR, data: { amount: 3 },
        });

        expect(job?.status).toBe("pending");
        expect(job?.context.trigger.data).toEqual({ amount: 3 });
        expect(job?.runAsHid).toBeUndefined();
        expect(job?.triggeredByHid).toBe(ACTOR);
    });

    describe("priority", () => {
        it("starts background jobs for a background workflow, normal ones for any other", async () => {
            const background = await createWorkflow({ priority: "background" });
            const normal = await createWorkflow({});
            emitContentCreate("orders", "Content__trg__orders.30");
            await settle();

            expect((await jobsOf(background)).map((job) => job.priority)).toEqual(["background"]);
            expect((await jobsOf(normal)).map((job) => job.priority)).toEqual(["normal"]);
        });

        it("starts background jobs for the writes of a background job, normal ones for the writes of a normal job", async () => {
            const workflow = await createWorkflow({});
            emitContentCreate("orders", "Content__trg__orders.31", { job: "WorkflowJob.6b2200000000000000000001", background: true });
            emitContentCreate("orders", "Content__trg__orders.32", { job: "WorkflowJob.6b2200000000000000000002", background: false });
            await settle();

            const priorities = Object.fromEntries((await jobsOf(workflow)).map((job) => [job.context.trigger.contentHid, job.priority]));
            expect(priorities).toEqual({ "Content__trg__orders.31": "background", "Content__trg__orders.32": "normal" });
        });

        it("starts background runs for the signals of a background job, normal ones for the signals of a normal job", async () => {
            const workflow = await createWorkflow({
                nodes: [{ id: "s1", nodeType: "workflow/trigger/startedByWorkflow", config: { signal: "recalculate" } }],
                edges: [],
            });
            const send = (cause: IJobCause) => runWithJobCause(cause, () => WorkflowTriggerService.getInstance().startBySignal({
                signal: "recalculate", data: {}, actorHid: ACTOR,
                caller: { workflow: "Workflow.6b2200000000000000000a01", job: cause.job, chain: [] },
            }));

            const fromBackground = await send({ job: "WorkflowJob.6b2200000000000000000003", background: true });
            const fromNormal = await send({ job: "WorkflowJob.6b2200000000000000000004", background: false });

            expect((await JobStore.getInstance().getById(fromBackground.started[0].job))?.priority).toBe("background");
            expect((await JobStore.getInstance().getById(fromNormal.started[0].job))?.priority).toBe("normal");
            expect(await jobsOf(workflow)).toHaveLength(2);
        });
    });

    describe("coalesce policy", () => {
        it("joins a start to the waiting run of its key, and starts a run for another key", async () => {
            const workflow = await createWorkflow({
                concurrency: { policy: "coalesce", key: "{{context(trigger:contentHid)}}" },
            });
            emitContentCreate("orders", "Content__trg__orders.40");
            emitContentCreate("orders", "Content__trg__orders.40");
            emitContentCreate("orders", "Content__trg__orders.41");
            await settle();

            expect((await jobsOf(workflow)).map((job) => job.concurrencyKey).sort())
                .toEqual(["Content__trg__orders.40", "Content__trg__orders.41"]);
        });

        it("answers a joined start with the waiting run", async () => {
            const workflow = await createWorkflow({
                concurrency: { policy: "coalesce", key: "fixed" },
                nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }],
                edges: [],
            });
            const first = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: ACTOR });
            const second = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: ACTOR });

            expect(second?._id).toBe(first?._id);
            expect(await jobsOf(workflow)).toHaveLength(1);
        });

        it("joins only a waiting run of the same user and tenant", async () => {
            const workflow = await createWorkflow({
                concurrency: { policy: "coalesce", key: "fixed" },
                nodes: [{ id: "m1", nodeType: "workflow/trigger/manual" }],
                edges: [],
            });
            const service = WorkflowTriggerService.getInstance();
            const first = await service.triggerManually({ workflow, userHid: ACTOR });
            const otherUser = await service.triggerManually({ workflow, userHid: "Content__system__users.60225da27a5b7d4bff0bf777" });
            const otherTenant = await service.triggerManually({ workflow, userHid: ACTOR, tenant: "Tenant.6b17f0a1c0ffee0000000001" });

            expect(new Set([first?._id, otherUser?._id, otherTenant?._id]).size).toBe(3);
            expect(await jobsOf(workflow)).toHaveLength(3);
        });

        it("lends a normal start's priority to the waiting background run it joins", async () => {
            const workflow = await createWorkflow({
                concurrency: { policy: "coalesce", key: "{{context(trigger:contentHid)}}" },
            });
            emitContentCreate("orders", "Content__trg__orders.42", { job: "WorkflowJob.6b2200000000000000000005", background: true });
            await settle();
            emitContentCreate("orders", "Content__trg__orders.42");
            await settle();

            expect((await jobsOf(workflow)).map((job) => job.priority)).toEqual(["normal"]);
        });

        it("queues a start behind a run that already started, and beside a waiting run of another trigger", async () => {
            const workflow = await createWorkflow({
                concurrency: { policy: "coalesce", key: "fixed" },
                nodes: [
                    { id: "m1", nodeType: "workflow/trigger/manual", config: { key: "one" } },
                    { id: "m2", nodeType: "workflow/trigger/manual", config: { key: "two" } },
                ],
                edges: [],
            });
            const service = WorkflowTriggerService.getInstance();
            const first = await service.triggerManually({ workflow, userHid: ACTOR, triggerKey: "one" });
            const other = await service.triggerManually({ workflow, userHid: ACTOR, triggerKey: "two" });
            expect(other?._id).not.toBe(first?._id);

            expect((await JobStore.getInstance().claimNext("runner-1"))?._id).toBe(first?._id);
            const again = await service.triggerManually({ workflow, userHid: ACTOR, triggerKey: "one" });
            expect(again?._id).not.toBe(first?._id);
            expect(await jobsOf(workflow)).toHaveLength(3);
        });
    });
});
