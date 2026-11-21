import * as Mongoose from "mongoose";
import { jest } from "@jest/globals";
import { contentTypeOf, hidPattern } from "herp-types";
import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import type { INodeRun, IWorkflowJobRecord } from "./types.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "./NodeType.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import SystemLogMessageService from "../../systemLogMessages/SystemLogMessageService.js";
import UserService from "../../user/UserService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import { WorkflowNodeType } from "./NodeType.js";
import { OMITTED_KEY, TRACE_SNAPSHOT_MAX_BYTES, TraceSnapshotBudget } from "./jobStateSize.js";
import { JobContext } from "./JobContext.js";
import { CreateContentNode } from "./nodes/CreateContentNode.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";

/**
 * @file Job document size e2e: a debug job cloning large records in a loop stays far below
 * MongoDB's 16 MB document limit (trimmed trace snapshots, identifier-only compensation
 * snapshots), and a job whose state cannot be stored — too large for real, a stubbed DAO
 * refusing with a size error or any other write error, mid-run, on suspend or on the terminal
 * write — still ends consistently: compensated, failed with the reason, logged, never left
 * running, and a once-guarded retry creates no duplicate. Debug logs of large records in a loop
 * are trimmed by the trace budget, so such a job succeeds; a trace copy that throws never fails
 * the run, and a created record always keeps its undo data — also across a resume from the
 * database, and for runs stored before the compensation field. A runner that lost its claim
 * leaves the job to its owner.
 */

const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const KB = 1024;
const MB = 1024 * 1024;
const PAYLOAD_BYTES = 900 * KB;
const RECORD_HID = "Content__sizing__inquiries.62fdfc4ef03c9f6631ad5b8f";

/** Publishes 17 MB — more than one job document can hold. */
class BigOutputNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/bigOutput", group: "utility", label: "Big output" };
    public async execute(): Promise<INodeOutcome> {
        return { outputs: { blob: "x".repeat(17 * MB) } };
    }
}

/** Another runner reclaims the job while this node runs, then it publishes 17 MB. */
class ReclaimedBigOutputNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/reclaimedBigOutput", group: "utility", label: "Reclaimed big output" };
    public async execute({ jobId }: INodeExecuteArgs): Promise<INodeOutcome> {
        await MongoAdapter.getInstance().getNativeDb().collection<IWorkflowJobRecord>("workflow__jobs")
            .updateOne({ _id: jobId }, { $set: { claimedBy: "another-runner" } });
        return { outputs: { blob: "x".repeat(17 * MB) } };
    }
}

/** Fails every run — the job ends in the compensation sweep. */
class FailNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/fail", group: "utility", label: "Fail" };
    public async execute(): Promise<INodeOutcome> {
        throw new Error("boom");
    }
}

/** Parks the job waiting for a callback; done once resumed. */
class WaitNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = { id: "workflow/test/wait", group: "utility", label: "Wait" };
    public async execute({ resuming }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming) { return { outputs: { resumed: true } }; }
        return { suspend: { reason: "callback", token: "size-spec" } };
    }
}

/** What the server answers for an update whose result exceeds 16 MB. */
function sizeError(): Error {
    return new Mongoose.mongo.MongoServerError({
        message: "BSONObj size: 18874427 (0x120003B) is invalid. Size must be between 0 and 16793600(16MB)",
        code: 10334,
    });
}

function documentBytes(job: IWorkflowJobRecord): number {
    return Mongoose.mongo.BSON.calculateObjectSize(job);
}

function isContainerRun(run: INodeRun, nodeId: string): boolean {
    return run.nodeId === nodeId && run.containerId === undefined;
}

type LogSpy = jest.SpiedFunction<typeof SystemLogMessageService.prototype.log>;

/** The system log entries a spy saw — read before mockRestore(), which forgets them. */
function logged(spy: LogSpy): Array<{ variant: string; message: string }> {
    return spy.mock.calls.map(([entry]) => ({ variant: entry.variant, message: entry.message }));
}

describe("Job document size e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sizing" });
    let counter = 0;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "orders",
            fields: { label: ConfigurationGenerator.fields.fieldString() },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "results",
            fields: {
                label: ConfigurationGenerator.fields.fieldString(),
                order: { ...ConfigurationGenerator.fields.fieldString(), optional: true },
                payload: { ...ConfigurationGenerator.fields.fieldString(), optional: true },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        NodeTypeService.getInstance().register(new BigOutputNode());
        NodeTypeService.getInstance().register(new ReclaimedBigOutputNode());
        NodeTypeService.getInstance().register(new WaitNode());
        NodeTypeService.getInstance().register(new FailNode());
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        return user;
    }

    async function count(user: User, entity: string): Promise<number> {
        const found = await ContentResolver.getInstance().findContent({ user, bundle: "sizing", entity });
        return found.data.length;
    }

    async function createWorkflow(definition: Pick<IWorkflow, "nodes" | "edges"> & { debug?: boolean }): Promise<string> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `sizing${counter++}`,
            label: "Sizing",
            ...definition,
        } as unknown as IWorkflow, "test");
        return workflow._hid.toString();
    }

    async function runManually(workflowHid: string, user: User, data: Record<string, unknown> = {}): Promise<IWorkflowJobRecord> {
        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow: WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!,
            userHid: user._hid.toString(),
            data,
        });
        await RunnerHost.getInstance().drainOnce();
        return (await JobStore.getInstance().getById(job!._id))!;
    }

    // ── Keeping the job document small ──────────────────────────────────

    async function createSources(user: User, amount: number): Promise<string[]> {
        const ids: string[] = [];
        for (let index = 0; index < amount; index++) {
            const created = await ContentResolver.getInstance().createContent({
                user, bundle: "sizing", entity: "results",
                content: { label: `source ${index}`, payload: "x".repeat(PAYLOAD_BYTES) },
            });
            ids.push(String(created._hid));
        }
        return ids;
    }

    /** An order, then per source record a clone saved as the order's own copy. */
    function copyWorkflow(debug: boolean): Promise<string> {
        return createWorkflow({
            debug,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "order", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/sourceIds)}}" } },
                {
                    id: "copy", nodeType: "workflow/data/clone", parent: "loop",
                    config: { bundle: "sizing", entity: "results" },
                    inputs: { id: "{{context(loop:item)}}", set: { order: "{{context(nodes:order/content/_hid)}}" } },
                },
                {
                    id: "save", nodeType: "workflow/data/create", parent: "loop",
                    config: { bundle: "sizing", entity: "results" },
                    inputs: { content: "{{context(nodes:copy/content)}}" },
                },
                { id: "after", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "start", to: "order" },
                { from: "order", to: "loop" },
                { from: "copy", to: "save" },
                { from: "loop", to: "after" },
            ],
        });
    }

    it("a debug job cloning five 900 KB records in a loop finishes far below 16 MB, downstream nodes get the full values", async () => {
        const user = privilegedUser();
        const sourceIds = await createSources(user, 5);
        const done = await runManually(await copyWorkflow(true), user, { sourceIds });

        expect(done.error ?? null).toBeNull();
        expect(done.status).toBe("done");
        // Before: four copies of every record (clone content + source, create input + output) — 18 MB.
        expect(documentBytes(done)).toBeLessThan(2 * MB);

        // The trace copies are trimmed: small fields kept, the payload cut.
        const copyRun = done.nodeRuns.find(r => r.nodeId === "copy")!;
        const content = copyRun.outputs?.content as Record<string, unknown>;
        const source = copyRun.outputs?.source as Record<string, unknown>;
        expect(content.label).toBe("source 0");
        expect(String(content.payload)).toMatch(/\[truncated: string of 900\.0 KB\]$/);
        expect(source._hid).toBe(sourceIds[0]);
        // The compensation snapshot keeps the created record's identity only.
        const saveRuns = done.nodeRuns.filter(r => r.nodeId === "save");
        expect(saveRuns).toHaveLength(5);
        for (const run of saveRuns) {
            expect(run.compensation).toEqual({ content: { _hid: expect.stringMatching(hidPattern(contentTypeOf("sizing", "results"))) } });
        }

        // Every copy carries the whole payload and names the order.
        const order = done.context.nodes.order.content as Record<string, unknown>;
        const copies = await ContentResolver.getInstance().findContent({
            user, bundle: "sizing", entity: "results", filter: { fields: { order: { $eq: String(order._hid) } } },
        });
        expect(copies.data).toHaveLength(5);
        for (const copy of copies.data) { expect(String(copy.payload)).toHaveLength(PAYLOAD_BYTES); }
    });

    it("without debug a compensable run stores only its compensation snapshot", async () => {
        const user = privilegedUser();
        const sourceIds = await createSources(user, 5);
        const done = await runManually(await copyWorkflow(false), user, { sourceIds });

        expect(done.status).toBe("done");
        expect(documentBytes(done)).toBeLessThan(200 * KB);
        for (const run of done.nodeRuns.filter(r => r.nodeId === "save" || r.nodeId === "order")) {
            expect(run.outputs).toBeUndefined();
            expect(Object.keys(run.compensation ?? {})).toEqual(["content"]);
        }
    });

    it("a debug job past the trace budget names the used-up budget instead of storing more", async () => {
        const user = privilegedUser();
        const sourceIds = await createSources(user, 2);
        const workflowHid = await createWorkflow({
            debug: true,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                {
                    id: "copy", nodeType: "workflow/data/clone", parent: "loop",
                    config: { bundle: "sizing", entity: "results" },
                    inputs: { id: "{{context(loop:item)}}" },
                },
            ],
            edges: [{ from: "start", to: "loop" }],
        });
        // 80 clones of a 900 KB record: 80 × 2 snapshots × 64 KB would be 10 MB of trace.
        const items = Array.from({ length: 80 }, (_, index) => sourceIds[index % 2]);
        const done = await runManually(workflowHid, user, { items });

        expect(done.status).toBe("done");
        expect(documentBytes(done)).toBeLessThan(6 * MB);
        const last = done.nodeRuns.filter(r => r.nodeId === "copy").at(-1)!;
        expect(last.outputs?.[OMITTED_KEY]).toMatch(/trace snapshot budget of this job \(4\.0 MB\) is used up/);
    });

    // ── A job state that cannot be stored ───────────────────────────────

    /** Menu action, once per record: an order with one line per item, then a value node. */
    function orderWorkflow(): Promise<string> {
        return createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/menu", config: { key: "go", once: true } },
                {
                    id: "order", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                {
                    id: "line", nodeType: "workflow/data/create", parent: "loop",
                    config: { bundle: "sizing", entity: "results" },
                    inputs: { content: { label: "{{context(loop:item)}}", order: "{{context(nodes:order/content/_hid)}}" } },
                },
                { id: "after", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "start", to: "order" },
                { from: "order", to: "loop" },
                { from: "loop", to: "after" },
            ],
        });
    }

    function convert(workflowHid: string, user: User): Promise<IWorkflowJobRecord | undefined> {
        return WorkflowTriggerService.getInstance().triggerExternal({
            workflow: WorkflowConfigService.getInstance().getWorkflowById(workflowHid)!,
            source: "menu",
            userHid: user._hid.toString(),
            contentId: RECORD_HID,
            data: { items: ["a", "b", "c"] },
        });
    }

    it("a refused state write mid-run compensates everything done, fails the job with the reason, and the retry creates no duplicate", async () => {
        const user = privilegedUser();
        const workflowHid = await orderWorkflow();
        const store = JobStore.getInstance();
        const realSave = store.saveProgress.bind(store);
        // The DAO refuses the write after the loop like MongoDB does for a document over 16 MB.
        const save = jest.spyOn(store, "saveProgress").mockImplementation(async (id, instanceId, args) => {
            if (args.nodeRuns.some(run => isContainerRun(run, "loop"))) { throw sizeError(); }
            return realSave(id, instanceId, args);
        });
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        let failedId: string;
        try {
            const job = await convert(workflowHid, user);
            await RunnerHost.getInstance().drainOnce();
            failedId = job!._id;
        } finally {
            save.mockRestore();
        }

        const failed = await store.getById(failedId);
        expect(failed?.status).toBe("compensated");
        expect(failed?.error).toContain(`Storing the job state after node "loop" failed: the job document would exceed MongoDB's 16.0 MB document limit`);
        expect(failed?.claimedBy).toBeUndefined();
        // Every create — the order and the three lines the unsaved loop made — was undone.
        const creates = failed!.nodeRuns.filter(r => r.nodeId === "order" || r.nodeId === "line");
        expect(creates).toHaveLength(4);
        for (const run of creates) { expect(run.logs.map(l => l.message)).toContain("compensated"); }
        expect(await count(user, "orders")).toBe(0);
        expect(await count(user, "results")).toBe(0);
        const entries = logged(log);
        log.mockRestore();
        expect(entries).toContainEqual({
            variant: "error",
            message: expect.stringContaining(`could not store its state after node "loop" and ended compensated`),
        });

        // The once-guard lets the retry run (nothing of the first attempt is left) — one order.
        const retry = await convert(workflowHid, user);
        await RunnerHost.getInstance().drainOnce();
        expect((await store.getById(retry!._id))?.status).toBe("done");
        expect(await count(user, "orders")).toBe(1);
        expect(await count(user, "results")).toBe(3);
        // A done run blocks further conversions of the record.
        await expect(convert(workflowHid, user)).rejects.toThrow(/already ran for this record/);
    });

    it("a state that outgrows 16 MB for real ends compensated with a trimmed terminal state", async () => {
        const user = privilegedUser();
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "big", nodeType: "workflow/test/bigOutput" },
                { id: "after", nodeType: "workflow/utility/value", inputs: { ok: true } },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "big" },
                { from: "big", to: "after" },
            ],
        });
        const job = await runManually(workflowHid, user);
        const entries = logged(log);
        log.mockRestore();

        expect(job.status).toBe("compensated");
        expect(job.error).toMatch(/^Storing the job state after node "big" failed: the job document would exceed MongoDB's 16\.0 MB document limit \(job state 17\.0 MB; largest parts: context nodes\.big 17\.0 MB/);
        expect(job.nodeRuns.map(r => r.nodeId)).toEqual(["start", "make", "big"]);
        expect(await count(user, "orders")).toBe(0);
        expect(job.nodeRuns.find(r => r.nodeId === "make")?.logs.map(l => l.message)).toEqual(["compensated"]);
        // The finished job keeps a trimmed context and says so on its last run.
        expect(String(job.context.nodes.big.blob)).toMatch(/\[truncated: string of 17\.0 MB\]$/);
        expect(documentBytes(job)).toBeLessThan(6 * MB);
        expect(job.nodeRuns.at(-1)?.logs.some(l => l.level === "warning" && l.message.startsWith("The trace of this job was trimmed"))).toBe(true);
        expect(entries).toContainEqual({ variant: "warning", message: expect.stringContaining("ended compensated with a trimmed trace") });
        expect(entries).toContainEqual({ variant: "error", message: expect.stringContaining(`after node "big" and ended compensated`) });
    });

    it("a Debug node logging large records in a loop (debug off) succeeds: every message is trimmed by the trace budget", async () => {
        const user = privilegedUser();
        const workflowHid = await createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "loop", nodeType: "workflow/logic/forEach", inputs: { items: "{{context(trigger:data/items)}}" } },
                {
                    id: "save", nodeType: "workflow/data/create", parent: "loop",
                    config: { bundle: "sizing", entity: "results" },
                    inputs: { content: { label: "{{context(loop:item)}}", payload: "{{context(trigger:data/payload)}}" } },
                },
                // Logs the whole 2 MB record on every iteration — debug off, so nothing else is stored.
                { id: "dbg", nodeType: "workflow/utility/debug", parent: "loop", inputs: { record: "{{context(nodes:save/content)}}" } },
            ],
            edges: [{ from: "start", to: "loop" }, { from: "save", to: "dbg" }],
        });
        const items = Array.from({ length: 9 }, (_, index) => `line ${index}`);
        const job = await runManually(workflowHid, user, { items, payload: "x".repeat(2 * MB) });

        // Before: 9 × 2 MB of log messages — the job failed with a document over 16 MB.
        expect(job.error ?? null).toBeNull();
        expect(job.status).toBe("done");
        expect(await count(user, "results")).toBe(9);
        const debugRuns = job.nodeRuns.filter(r => r.nodeId === "dbg");
        expect(debugRuns).toHaveLength(9);
        for (const run of debugRuns) {
            const message = run.logs[0]?.message ?? "";
            expect(Buffer.byteLength(message, "utf8")).toBeLessThanOrEqual(TRACE_SNAPSHOT_MAX_BYTES);
            expect(message).toMatch(/^\{"record":\{.*\[truncated: string of 2\.0 MB\]$/);
        }
        // What is left is the trigger payload in the context (twice 2 MB) and the trimmed logs.
        expect(documentBytes(job)).toBeLessThan(5 * MB);
    });

    // ── A trace copy can never cost a record its undo ───────────────────

    /** A debug job creating an order, then failing: the sweep must undo the order. */
    function makeThenFail(): Promise<string> {
        return createWorkflow({
            debug: true,
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "fail", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "fail" },
            ],
        });
    }

    it("a trace copy that throws is replaced by a marker, the run stays done and keeps its undo data", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenFail();
        const snapshot = jest.spyOn(TraceSnapshotBudget.prototype, "snapshot").mockImplementation(() => {
            throw new Error("snapshot exploded");
        });
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            snapshot.mockRestore();
        }

        const make = job.nodeRuns.find(r => r.nodeId === "make")!;
        expect(make.status).toBe("done");
        expect(make.inputs).toEqual({ [OMITTED_KEY]: "trace copy failed: snapshot exploded" });
        expect(make.outputs).toEqual({ [OMITTED_KEY]: "trace copy failed: snapshot exploded" });
        expect(make.compensation).toEqual({ content: { _hid: expect.stringMatching(hidPattern(contentTypeOf("sizing", "orders"))) } });
        // The later failure undoes the order through that snapshot.
        expect(job.status).toBe("compensated");
        expect(make.logs.map(l => l.message)).toContain("compensated");
        expect(await count(user, "orders")).toBe(0);
    });

    it("a compensation snapshot that throws keeps the full outputs as the undo data", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenFail();
        const snapshot = jest.spyOn(CreateContentNode.prototype, "compensationSnapshot").mockImplementation(() => {
            throw new Error("unexpected outputs");
        });
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            snapshot.mockRestore();
        }

        const make = job.nodeRuns.find(r => r.nodeId === "make")!;
        expect(make.status).toBe("done");
        expect((make.compensation?.content as Record<string, unknown>).label).toBe("order");
        expect(make.logs.map(l => l.message)).toEqual([
            "compensation snapshot failed (unexpected outputs); the full outputs are kept for the undo",
            "compensated",
        ]);
        expect(job.status).toBe("compensated");
        expect(await count(user, "orders")).toBe(0);
    });

    it("a run that fails after its effect (publishing its outputs) is undone through its compensation snapshot", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenFail();
        const original = JobContext.prototype.publishNodeOutputs;
        const publish = jest.spyOn(JobContext.prototype, "publishNodeOutputs").mockImplementation(function (this: JobContext, nodeId: string, outputs: Record<string, unknown>) {
            if (nodeId === "make") { throw new Error("context refused the outputs"); }
            original.call(this, nodeId, outputs);
        });
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            publish.mockRestore();
        }

        const make = job.nodeRuns.find(r => r.nodeId === "make")!;
        expect(make.status).toBe("failed");
        expect(make.error).toBe("context refused the outputs");
        expect(make.compensation).toEqual({ content: { _hid: expect.stringMatching(hidPattern(contentTypeOf("sizing", "orders"))) } });
        expect(make.logs.map(l => l.message)).toContain("compensated");
        expect(job.status).toBe("compensated");
        expect(job.compensationIncomplete).toBeUndefined();
        expect(await count(user, "orders")).toBe(0);
    });

    /** An order, then a wait for a callback, then a failure: the sweep runs after the resume. */
    function makeWaitThenFail(): Promise<string> {
        return createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                { id: "wait", nodeType: "workflow/test/wait" },
                { id: "fail", nodeType: "workflow/test/fail" },
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: "wait" },
                { from: "wait", to: "fail" },
            ],
        });
    }

    async function resumeAndRun(jobId: string): Promise<IWorkflowJobRecord> {
        expect(await JobStore.getInstance().resume(jobId, { token: "size-spec", payload: {} })).toBe(true);
        await RunnerHost.getInstance().drainOnce();
        return (await JobStore.getInstance().getById(jobId))!;
    }

    it("a job resumed from the database undoes its create through the stored compensation snapshot", async () => {
        const user = privilegedUser();
        const suspended = await runManually(await makeWaitThenFail(), user);
        expect(suspended.status).toBe("suspended");
        expect(suspended.nodeRuns.find(r => r.nodeId === "make")?.compensation).toBeDefined();
        expect(await count(user, "orders")).toBe(1);

        const job = await resumeAndRun(suspended._id);
        expect(job.status).toBe("compensated");
        expect(job.compensationIncomplete).toBeUndefined();
        expect(await count(user, "orders")).toBe(0);
    });

    it("a run persisted before the compensation field (outputs only) is still undone after a resume", async () => {
        const user = privilegedUser();
        const suspended = await runManually(await makeWaitThenFail(), user);
        // What the previous engine stored: the full outputs on the run, no compensation snapshot.
        const legacyRuns = suspended.nodeRuns.map((run): INodeRun => {
            if (run.nodeId !== "make") { return run; }
            const { compensation: _compensation, ...legacy } = run;
            return { ...legacy, outputs: suspended.context.nodes.make };
        });
        await MongoAdapter.getInstance().getNativeDb().collection<IWorkflowJobRecord>("workflow__jobs")
            .updateOne({ _id: suspended._id }, { $set: { nodeRuns: legacyRuns } });

        const job = await resumeAndRun(suspended._id);
        expect(job.nodeRuns.find(r => r.nodeId === "make")?.compensation).toBeUndefined();
        expect(job.status).toBe("compensated");
        expect(await count(user, "orders")).toBe(0);
    });

    it("a runner that lost its claim neither undoes nor reports an end when the state outgrows 16 MB", async () => {
        const user = privilegedUser();
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        const workflowHid = await makeThenNode({ id: "big", nodeType: "workflow/test/reclaimedBigOutput" });
        const job = await runManually(workflowHid, user);
        const entries = logged(log);
        log.mockRestore();

        // The job belongs to the other runner: still running, its record kept for it.
        expect(job.status).toBe("running");
        expect(job.claimedBy).toBe("another-runner");
        expect(await count(user, "orders")).toBe(1);
        expect(entries).toEqual([{
            variant: "error",
            message: expect.stringContaining(`could not store its state after node "big"; its claim was lost meanwhile`),
        }]);
    });

    function makeThenNode(next: { id: string; nodeType: string }): Promise<string> {
        return createWorkflow({
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "make", nodeType: "workflow/data/create",
                    config: { bundle: "sizing", entity: "orders" },
                    inputs: { content: { label: "order" } },
                },
                next,
            ],
            edges: [
                { from: "start", to: "make" },
                { from: "make", to: next.id },
            ],
        });
    }

    it("any other refused write ends the job the same way", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenNode({ id: "after", nodeType: "workflow/utility/value" });
        const save = jest.spyOn(JobStore.getInstance(), "saveProgress").mockRejectedValue(new Error("connection reset by peer"));
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            save.mockRestore();
        }

        expect(job.status).toBe("compensated");
        expect(job.error).toBe(`Storing the job state after node "make" failed: connection reset by peer`);
        expect(await count(user, "orders")).toBe(0);
    });

    it("a refused suspend write compensates and fails the job instead of leaving it running", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenNode({ id: "wait", nodeType: "workflow/test/wait" });
        const suspend = jest.spyOn(JobStore.getInstance(), "suspend").mockRejectedValue(sizeError());
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            suspend.mockRestore();
        }

        expect(job.status).toBe("compensated");
        expect(job.error).toContain(`Storing the job state after node "wait" failed: the job document would exceed`);
        expect(job.waitState).toBeUndefined();
        expect(await count(user, "orders")).toBe(0);
    });

    it("a terminal write that cannot store the full state stores a trimmed one", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenNode({ id: "after", nodeType: "workflow/utility/value" });
        const store = JobStore.getInstance();
        const finish = jest.spyOn(store, "finish").mockRejectedValueOnce(sizeError());
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            finish.mockRestore();
        }
        const entries = logged(log);
        log.mockRestore();

        // Done stays done — the work is complete, only its trace was trimmed.
        expect(job.status).toBe("done");
        expect(job.error ?? null).toBeNull();
        expect(await count(user, "orders")).toBe(1);
        expect(job.nodeRuns.at(-1)?.logs.map(l => l.message)).toEqual([
            expect.stringMatching(/^The trace of this job was trimmed: its full state could not be stored \(the job document would exceed/),
        ]);
        expect(entries).toContainEqual({ variant: "warning", message: expect.stringContaining("ended done with a trimmed trace") });
    });

    it("when no terminal state can be stored, the status alone is written over the last stored progress", async () => {
        const user = privilegedUser();
        const workflowHid = await makeThenNode({ id: "after", nodeType: "workflow/utility/value" });
        const store = JobStore.getInstance();
        const finish = jest.spyOn(store, "finish").mockRejectedValue(sizeError());
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");
        let job: IWorkflowJobRecord;
        try {
            job = await runManually(workflowHid, user);
        } finally {
            finish.mockRestore();
        }
        const entries = logged(log);
        log.mockRestore();

        expect(job.status).toBe("done");
        expect(job.claimedBy).toBeUndefined();
        expect(job.endedAt).toBeInstanceOf(Date);
        // The last progress write after "after" is what the job keeps.
        expect(job.nodeRuns.map(r => r.nodeId)).toEqual(["start", "make", "after"]);
        expect(job.nodeRuns.at(-1)?.logs).toEqual([]);
        expect(entries).toContainEqual({ variant: "error", message: expect.stringContaining("ended done keeping its last stored progress") });
    });
});
