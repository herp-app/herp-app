import { jest } from "@jest/globals";
import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import type { IWorkflowJobRecord } from "./types.js";
import type { ICompensateArgs, INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "./NodeType.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowResolver from "../../../resolvers/WorkflowResolver.js";
import DataError from "../../systemLogMessages/DataError.js";
import PermissionError from "../../permissions/PermissionError.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import UserService from "../../user/UserService.js";
import { hidOf } from "../../utils/helper.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import NodeTypeService from "./NodeTypeService.js";
import { WorkflowNodeType } from "./NodeType.js";
import { CreateContentNode } from "./nodes/CreateContentNode.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";

/**
 * @file Incomplete compensation e2e: a once-per-record job whose undo partly fails (an undo
 * throws, or its node type is gone) is flagged and reported to the system log, blocks every
 * further start for the record with a message naming the leftovers, and stays blocked until an
 * admin (Workflow update) resolves it. The block covers only the same trigger node and record; a
 * runner crash inside the sweep flags the job too. So does a job that ends without any undo after
 * creating records — cancelled while running or waiting, ended by a cancelling End node, or
 * crashed while running — with the created records listed as its leftovers. Fully compensated,
 * plain failed and plain cancelled jobs keep allowing a retry.
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const RECORD_HID = "Content__leftovers__inquiries.62fdfc4ef03c9f6631ad5b8f";

/** Fails every run — the job ends in the compensation sweep. */
class FailNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/fail", group: "utility", label: "Fail" };
    public async execute(): Promise<INodeOutcome> {
        throw new Error("the order could not be confirmed");
    }
}

/** Requests the cancellation of its own job — the engine stops before the next node. */
class CancelSelfNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/cancel", group: "utility", label: "Cancel" };
    public async execute({ jobId }: INodeExecuteArgs): Promise<INodeOutcome> {
        await JobStore.getInstance().requestCancel(jobId);
        return { outputs: {} };
    }
}

/** Parks the job until a callback (never sent here) — a run waiting after its first effects. */
class WaitNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/wait", group: "utility", label: "Wait" };
    public async execute(): Promise<INodeOutcome> {
        return { suspend: { reason: "callback", token: "never-sent" } };
    }
}

type LogSpy = jest.SpiedFunction<typeof SystemLogMessageService.prototype.log>;

/** The system log entries a spy saw — read before mockRestore(), which forgets them. */
function logged(spy: LogSpy): Array<{ variant: string; message: string; details?: string }> {
    return spy.mock.calls.map(([entry]) => ({ variant: entry.variant, message: entry.message, details: entry.details }));
}

describe("Incomplete compensation e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "leftovers" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        for (const name of ["orders", "lines"]) {
            test.addConfiguration({
                ...ConfigurationGenerator.entities.entity(),
                bundle: bundle._hid.toString(),
                name,
                fields: { label: ConfigurationGenerator.fields.fieldString() },
            });
        }
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        NodeTypeService.getInstance().register(new FailNode());
        NodeTypeService.getInstance().register(new CancelSelfNode());
        NodeTypeService.getInstance().register(new WaitNode());
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function admin(): User {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["all"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        return user;
    }

    async function count(user: User, entity: string): Promise<number> {
        return (await hids(user, entity)).length;
    }

    async function hids(user: User, entity: string): Promise<string[]> {
        const found = await ContentResolver.getInstance().findContent({ user, bundle: "leftovers", entity });
        return found.data.map(record => hidOf(record));
    }

    /** Menu action, once per record: an order and one line, then a failing confirmation. */
    async function convertWorkflow(): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `leftovers${counter++}`,
            label: "Leftovers",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", once: true } },
                {
                    id: "order", nodeType: "workflow/data/create",
                    config: { bundle: "leftovers", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                {
                    id: "line", nodeType: "workflow/data/create",
                    config: { bundle: "leftovers", entity: "lines" },
                    inputs: { content: { label: "line" } },
                },
                { id: "confirm", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "order" },
                { from: "order", to: "line" },
                { from: "line", to: "confirm" },
            ],
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    /** Menu action, once per record ("go"), over a chain of nodes after the trigger. */
    async function chainWorkflow(label: string, nodes: Array<Record<string, unknown>>): Promise<string> {
        const chain = [{ id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", once: true } }, ...nodes];
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `leftovers${counter++}`,
            label,
            nodes: chain,
            edges: chain.slice(1).map((node, index) => ({ from: chain[index].id, to: node.id })),
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    const ORDER_NODE = { id: "order", nodeType: "workflow/data/create", config: { bundle: "leftovers", entity: "orders" }, inputs: { content: { label: "order" } } };
    const LINE_NODE = { id: "line", nodeType: "workflow/data/create", config: { bundle: "leftovers", entity: "lines" }, inputs: { content: { label: "line" } } };

    function convert(workflowHid: string, user: User): Promise<{ jobId?: string; dropped: boolean }> {
        return WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: RECORD_HID },
        );
    }

    async function convertAndRun(workflowHid: string, user: User): Promise<IWorkflowJobRecord> {
        const started = await convert(workflowHid, user);
        await RunnerHost.getInstance().drainOnce();
        return (await JobStore.getInstance().getById(started.jobId as string))!;
    }

    /** The undo of the line fails (e.g. the role may create but not delete lines); the order's works. */
    function failLineUndo(): jest.SpiedFunction<typeof CreateContentNode.prototype.compensate> {
        const original = CreateContentNode.prototype.compensate;
        return jest.spyOn(CreateContentNode.prototype, "compensate").mockImplementation(async function (this: CreateContentNode, args: ICompensateArgs) {
            if (args.node.id === "line") { throw new Error("no permission to delete lines"); }
            return original.call(this, args);
        });
    }

    it("a partly failed undo blocks the record until an admin resolves the job", async () => {
        const user = admin();
        const workflowHid = await convertWorkflow();
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const undo = failLineUndo();
        let job: IWorkflowJobRecord;
        try {
            job = await convertAndRun(workflowHid, user);
        } finally {
            undo.mockRestore();
        }
        const entries = logged(log);
        log.mockRestore();

        // The order was undone, the line was left behind.
        expect(job.status).toBe("compensated");
        expect(job.compensationIncomplete).toBe(true);
        expect(job.nodeRuns.find(r => r.nodeId === "line")?.logs.map(l => l.message))
            .toContain("compensation failed: no permission to delete lines");
        expect(await count(user, "orders")).toBe(0);
        expect(await count(user, "lines")).toBe(1);
        expect(entries).toContainEqual({
            variant: "error",
            message: expect.stringContaining(`job ${job._id} ended compensated but could not undo everything`),
            details: expect.stringContaining(`stays blocked for ${RECORD_HID}\nnode "line": no permission to delete lines`),
        });

        // The next start is refused with the reason; the button stays pressable to show it.
        const refusal = convert(workflowHid, user);
        await expect(refusal).rejects.toBeInstanceOf(DataError);
        await expect(refusal).rejects.toThrow(/left records behind that were not undone\. An administrator must check them/);
        const info = await WorkflowResolver.getInstance().getTriggerInfo(workflowHid, user, { source: "menu", trigger: "go", contentId: RECORD_HID });
        expect(info.alreadyRan).toBe(false);
        // Retention keeps the blocking job.
        expect(await JobStore.getInstance().purgeFinished(new Date(Date.now() + 60_000))).toBe(0);

        // Resolving needs the job administration permission (Workflow update).
        const reader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
            ContentGenerator.users.permission("Workflow", ["read"]),
        ]));
        await expect(WorkflowResolver.getInstance().resolveJob(reader, job._id)).rejects.toBeInstanceOf(PermissionError);

        const resolveLog = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        expect(await WorkflowResolver.getInstance().resolveJob(user, job._id)).toEqual({ resolved: true });
        const resolveEntries = logged(resolveLog);
        resolveLog.mockRestore();
        expect(resolveEntries).toContainEqual(expect.objectContaining({ variant: "info", message: expect.stringContaining(`the leftovers of job ${job._id} were resolved`) }));
        const resolved = await JobStore.getInstance().getById(job._id);
        expect(resolved?.compensationResolvedAt).toBeInstanceOf(Date);
        expect(resolved?.compensationResolvedByHid).toBe(user._hid.toString());
        // Nothing left to resolve.
        expect(await WorkflowResolver.getInstance().resolveJob(user, job._id)).toEqual({ resolved: false });

        // The retry runs again: it fails like before, but this time its undo succeeds completely.
        const retry = await convertAndRun(workflowHid, user);
        expect(retry.status).toBe("compensated");
        expect(retry.compensationIncomplete).toBeUndefined();
        expect(await count(user, "orders")).toBe(0);
        expect(await count(user, "lines")).toBe(1);
        // A fully compensated job never blocks: a third start is accepted.
        expect((await convert(workflowHid, user)).jobId).toBeTruthy();
    });

    it("an undo that fails for every effect ends failed and blocks as well", async () => {
        const user = admin();
        const workflowHid = await convertWorkflow();
        const undo = jest.spyOn(CreateContentNode.prototype, "compensate").mockRejectedValue(new Error("database unavailable"));
        let job: IWorkflowJobRecord;
        try {
            job = await convertAndRun(workflowHid, user);
        } finally {
            undo.mockRestore();
        }

        expect(job.status).toBe("failed");
        expect(job.compensationIncomplete).toBe(true);
        expect(await count(user, "orders")).toBe(1);
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind/);
    });

    it("undo data whose node type is no longer registered counts as a failed undo", async () => {
        const user = admin();
        const workflowHid = await convertWorkflow();
        const service = NodeTypeService.getInstance();
        const original = service.getNodeType.bind(service);
        // Only the sweep looks node types up this way; execution uses getNodeTypeStrict.
        const lookup = jest.spyOn(service, "getNodeType").mockImplementation(id => id === "workflow/data/create" ? undefined : original(id));
        let job: IWorkflowJobRecord;
        try {
            job = await convertAndRun(workflowHid, user);
        } finally {
            lookup.mockRestore();
        }

        expect(job.status).toBe("failed");
        expect(job.compensationIncomplete).toBe(true);
        expect(job.nodeRuns.find(r => r.nodeId === "order")?.logs.map(l => l.message))
            .toContain(`compensation failed: node type "workflow/data/create" is not registered`);
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind/);
    });

    it("the block covers only the same trigger node and record", async () => {
        const user = admin();
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `leftovers${counter++}`,
            label: "Two buttons",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", once: true } },
                { id: "other", nodeType: "workflow/trigger/menu", config: { key: "other", once: true } },
                {
                    id: "order", nodeType: "workflow/data/create",
                    config: { bundle: "leftovers", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "confirm", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "order" },
                { from: "other", to: "order" },
                { from: "order", to: "confirm" },
            ],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();
        const undo = jest.spyOn(CreateContentNode.prototype, "compensate").mockRejectedValue(new Error("no permission to delete orders"));
        try {
            expect((await convertAndRun(workflowHid, user)).compensationIncomplete).toBe(true);
        } finally {
            undo.mockRestore();
        }

        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind/);
        const start = (key: string, contentId: string) => WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, key, { source: "menu", contentId },
        );
        expect((await start("go", "Content__leftovers__inquiries.62fdfc4ef03c9f6631ad5b90")).jobId).toBeTruthy();
        expect((await start("other", RECORD_HID)).jobId).toBeTruthy();
    });

    it("a runner crash inside the sweep flags the job, logs it and blocks the record", async () => {
        const user = admin();
        const workflowHid = await convertWorkflow();
        const store = JobStore.getInstance();
        // Every terminal write fails: the engine throws out of the sweep, the runner's crash path ends the job.
        const finish = jest.spyOn(store, "finish").mockRejectedValue(new Error("connection reset by peer"));
        const preserving = jest.spyOn(store, "finishPreservingProgress").mockRejectedValue(new Error("connection reset by peer"));
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        let job: IWorkflowJobRecord;
        try {
            job = await convertAndRun(workflowHid, user);
        } finally {
            finish.mockRestore();
            preserving.mockRestore();
        }
        const entries = logged(log);
        log.mockRestore();

        expect(job.status).toBe("failed");
        expect(job.compensationIncomplete).toBe(true);
        expect(job.claimedBy).toBeUndefined();
        expect(entries).toContainEqual(expect.objectContaining({
            variant: "error",
            message: expect.stringContaining(`job ${job._id} crashed while undoing its effects`),
        }));
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind/);
    });

    it("a failed job without anything to undo keeps allowing a retry", async () => {
        const user = admin();
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `leftovers${counter++}`,
            label: "Plain failure",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", once: true } },
                { id: "confirm", nodeType: "workflow/test/fail" },
            ],
            edges: [{ from: "start", to: "confirm" }],
        } as unknown as IWorkflow, "test");
        const workflowHid = workflow._hid.toString();

        const failed = await convertAndRun(workflowHid, user);
        expect(failed.status).toBe("failed");
        expect(failed.compensationIncomplete).toBeUndefined();
        expect((await convert(workflowHid, user)).jobId).toBeTruthy();
    });

    it("a run cancelled after it created records keeps them as leftovers and blocks the record until an admin resolves it", async () => {
        const user = admin();
        const workflowHid = await chainWorkflow("Cancelled after creating", [
            ORDER_NODE, LINE_NODE,
            { id: "stop", nodeType: "workflow/test/cancel" },
            { id: "confirm", nodeType: "workflow/test/fail" },
        ]);
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const job = await convertAndRun(workflowHid, user);
        const entries = logged(log);
        log.mockRestore();

        // Cancelling undoes nothing and stops before the next node.
        const [order] = await hids(user, "orders");
        const [line] = await hids(user, "lines");
        expect(order).toBeTruthy();
        expect(line).toBeTruthy();
        expect(job.status).toBe("cancelled");
        expect(job.error).toBeFalsy();
        expect(job.nodeRuns.map(r => r.nodeId)).toEqual(["start", "order", "line", "stop"]);
        expect(job.compensationIncomplete).toBe(true);
        expect(job.leftovers).toEqual({ cause: "cancelled", effects: [{ nodeId: "order", target: order }, { nodeId: "line", target: line }] });
        expect(entries).toContainEqual({
            variant: "error",
            message: expect.stringContaining(`job ${job._id} was cancelled after it created records that were not undone`),
            details: expect.stringContaining(`stays blocked for ${RECORD_HID}\nnode "order": ${order}\nnode "line": ${line}`),
        });
        // The trace read carries the leftovers.
        expect((await WorkflowResolver.getInstance().getJobById(user, job._id))?.leftovers).toEqual(job.leftovers);

        // The next start is refused like after a failed undo; the button stays pressable to explain it.
        await expect(convert(workflowHid, user)).rejects.toBeInstanceOf(DataError);
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind that were not undone/);
        const info = await WorkflowResolver.getInstance().getTriggerInfo(workflowHid, user, { source: "menu", trigger: "go", contentId: RECORD_HID });
        expect(info.alreadyRan).toBe(false);
        expect(await JobStore.getInstance().purgeFinished(new Date(Date.now() + 60_000))).toBe(0);
        // Only this record is blocked.
        const other = await WorkflowResolver.getInstance().triggerWorkflow(
            workflowHid, undefined, user, undefined, "go", { source: "menu", contentId: "Content__leftovers__inquiries.62fdfc4ef03c9f6631ad5b90" },
        );
        expect(other.jobId).toBeTruthy();

        // Resolving lifts the block.
        expect(await WorkflowResolver.getInstance().resolveJob(user, job._id)).toEqual({ resolved: true });
        expect((await convert(workflowHid, user)).jobId).toBeTruthy();
    });

    it("cancelling a run that waits after creating records flags it the same way", async () => {
        const user = admin();
        const workflowHid = await chainWorkflow("Waiting after creating", [
            ORDER_NODE,
            { id: "wait", nodeType: "workflow/test/wait" },
            LINE_NODE,
        ]);
        const waiting = await convertAndRun(workflowHid, user);
        expect(waiting.status).toBe("suspended");

        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        expect(await WorkflowResolver.getInstance().cancelJob(user, waiting._id)).toEqual({ cancelled: true });
        const entries = logged(log);
        log.mockRestore();

        const job = (await JobStore.getInstance().getById(waiting._id))!;
        const [order] = await hids(user, "orders");
        expect(job.status).toBe("cancelled");
        expect(job.compensationIncomplete).toBe(true);
        expect(job.leftovers).toEqual({ cause: "cancelled", effects: [{ nodeId: "order", target: order }] });
        expect(await count(user, "lines")).toBe(0);
        expect(entries).toContainEqual(expect.objectContaining({
            variant: "error",
            message: expect.stringContaining(`job ${job._id} was cancelled after it created records that were not undone`),
        }));
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind that were not undone/);
    });

    it("an End node ending cancelled after creating records keeps them as leftovers too", async () => {
        const user = admin();
        const workflowHid = await chainWorkflow("Declined after creating", [
            ORDER_NODE,
            { id: "end", nodeType: "workflow/utility/end", config: { status: "cancelled" } },
        ]);
        const job = await convertAndRun(workflowHid, user);

        expect(job.status).toBe("cancelled");
        expect(job.compensationIncomplete).toBe(true);
        expect(job.leftovers).toEqual({ cause: "cancelled", effects: [{ nodeId: "order", target: (await hids(user, "orders"))[0] }] });
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind that were not undone/);
    });

    it("a crash while running after creating records flags the job, logs it and blocks the record", async () => {
        const user = admin();
        const workflowHid = await chainWorkflow("Crash after creating", [
            ORDER_NODE, LINE_NODE,
            { id: "confirm", nodeType: "workflow/test/fail" },
        ]);
        const started = await convert(workflowHid, user);
        const store = JobStore.getInstance();
        // The engine's poll before the third node throws: an unexpected exception outside any
        // node — the runner's crash path ends the job, no undo runs.
        const poll = jest.spyOn(store, "isCancellationRequested")
            .mockResolvedValueOnce(false)
            .mockResolvedValueOnce(false)
            .mockRejectedValue(new Error("connection reset by peer"));
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        try {
            await RunnerHost.getInstance().drainOnce();
        } finally {
            poll.mockRestore();
        }
        const entries = logged(log);
        log.mockRestore();

        const job = (await store.getById(started.jobId as string))!;
        const [order] = await hids(user, "orders");
        const [line] = await hids(user, "lines");
        expect(job.status).toBe("failed");
        expect(job.error).toBe("connection reset by peer");
        expect(job.claimedBy).toBeUndefined();
        expect(job.compensationIncomplete).toBe(true);
        expect(job.leftovers).toEqual({ cause: "crashed", effects: [{ nodeId: "order", target: order }, { nodeId: "line", target: line }] });
        expect(entries).toContainEqual({
            variant: "error",
            message: expect.stringContaining(`job ${job._id} crashed after it created records that were not undone`),
            details: expect.stringContaining(`node "order": ${order}\nnode "line": ${line}\nconnection reset by peer`),
        });
        expect(entries.some(entry => entry.message.includes("crashed while undoing its effects"))).toBe(false);
        await expect(convert(workflowHid, user)).rejects.toThrow(/left records behind that were not undone/);
    });

    it("a run cancelled before it created anything keeps allowing a retry", async () => {
        const user = admin();
        const workflowHid = await chainWorkflow("Cancelled early", [
            { id: "stop", nodeType: "workflow/test/cancel" },
            ORDER_NODE,
        ]);
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const job = await convertAndRun(workflowHid, user);
        const entries = logged(log);
        log.mockRestore();

        expect(job.status).toBe("cancelled");
        expect(job.compensationIncomplete).toBeUndefined();
        expect(job.leftovers).toBeUndefined();
        expect(await count(user, "orders")).toBe(0);
        expect(entries.filter(entry => entry.variant === "error")).toEqual([]);
        expect((await convert(workflowHid, user)).jobId).toBeTruthy();
    });
});
