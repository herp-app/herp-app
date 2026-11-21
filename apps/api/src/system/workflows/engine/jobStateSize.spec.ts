import * as Mongoose from "mongoose";
import type { IJobContext, INodeRun } from "./types.js";
import {
    OMITTED_KEY,
    TRACE_JOB_BUDGET_BYTES,
    TRACE_LOG_EXHAUSTED_BYTES,
    TRACE_SNAPSHOT_MAX_BYTES,
    TraceSnapshotBudget,
    bsonSize,
    compactJobState,
    describeJobStateSize,
    describePersistError,
    isDocumentTooLargeError,
    shrinkRecord,
} from "./jobStateSize.js";

/**
 * @file Unit specs of the job state size limits: trimming of trace snapshots (small fields kept,
 * large values trimmed or marked), the per-job trace budget for snapshots and run log messages,
 * the compacted terminal state and the recognition and description of document-too-large write
 * errors.
 */

const KB = 1024;
const MB = 1024 * 1024;

function run(nodeId: string, extra: Partial<INodeRun> = {}): INodeRun {
    return {
        nodeId, nodeType: "workflow/utility/value", attempt: 1, status: "done",
        startedAt: new Date(), endedAt: new Date(), logs: [], ...extra,
    };
}

describe("jobStateSize", () => {

    describe("shrinkRecord", () => {
        it("returns the record itself when it fits", () => {
            const record = { a: 1, b: "two", c: [3] };
            expect(shrinkRecord(record, KB).value).toBe(record);
        });

        it("keeps the small fields and truncates the large value", () => {
            const record = { _hid: "Content__a__results.aaaaaaaaaaaaaaaaaaaaaaaa", label: "copy", payload: "x".repeat(900 * KB) };
            const { value, size } = shrinkRecord(record, 64 * KB);

            expect(value._hid).toBe(record._hid);
            expect(value.label).toBe("copy");
            expect(String(value.payload)).toMatch(/… \[truncated: string of 900\.0 KB\]$/);
            expect(size).toBeLessThanOrEqual(64 * KB);
            expect(size).toBe(bsonSize(value));
        });

        it("cuts multi-byte text by bytes, within the budget", () => {
            const { size } = shrinkRecord({ text: "ü€😀".repeat(100 * KB) }, 4 * KB);
            expect(size).toBeLessThanOrEqual(4 * KB);
        });

        it("descends into large nested records, so their small fields survive", () => {
            const big = (label: string) => ({ _hid: `Content__a__results.${label}`, label, payload: "y".repeat(500 * KB) });
            const record = { content: big("content"), source: big("source"), flag: true };
            const { value } = shrinkRecord(record, 64 * KB);

            const content = value.content as Record<string, unknown>;
            const source = value.source as Record<string, unknown>;
            expect(value.flag).toBe(true);
            expect(content._hid).toBe("Content__a__results.content");
            expect(source._hid).toBe("Content__a__results.source");
            expect(String(content.payload)).toContain("[truncated: string of 500.0 KB]");
            // The original key order is kept.
            expect(Object.keys(value)).toEqual(["content", "source", "flag"]);
        });

        it("keeps leading array items and names how many were left out", () => {
            const items = Array.from({ length: 1000 }, (_, index) => ({ index, text: "z".repeat(KB) }));
            const { value, size } = shrinkRecord({ items }, 16 * KB);

            const kept = value.items as unknown[];
            expect(kept.length).toBeGreaterThan(5);
            expect(kept.length).toBeLessThan(20);
            expect(kept[0]).toEqual(items[0]);
            expect(kept.at(-1)).toMatch(/^\[omitted: \d+ more items\]$/);
            expect(size).toBeLessThanOrEqual(16 * KB);
        });

        it("marks large values without room to show anything and summarizes beyond the listed ones", () => {
            const record: Record<string, unknown> = {};
            for (let index = 0; index < 30; index++) { record[`field${index}`] = "w".repeat(10 * KB); }
            const { value, size } = shrinkRecord(record, 2 * KB);

            const listed = Object.keys(value).filter(key => key !== OMITTED_KEY);
            expect(listed).toHaveLength(20);
            // A share too small to show anything gives a marker; what the markers leave is shared.
            expect(value.field0).toBe("[omitted: string, 10.0 KB]");
            for (const key of listed) { expect(value[key]).toMatch(/^\[omitted: string, 10\.0 KB\]$|… \[truncated: string of 10\.0 KB\]$/); }
            expect(value[OMITTED_KEY]).toMatch(/^10 more fields, 100\.\d KB$/);
            expect(size).toBeLessThanOrEqual(2 * KB);
        });

        it("never replaces values smaller than their marker", () => {
            const record: Record<string, unknown> = { large: "v".repeat(100 * KB) };
            for (let index = 0; index < 10; index++) { record[`id${index}`] = `#${index}`; }
            const { value } = shrinkRecord(record, 0);
            for (let index = 0; index < 10; index++) { expect(value[`id${index}`]).toBe(`#${index}`); }
            expect(value.large).toMatch(/^\[omitted: string/);
        });
    });

    describe("TraceSnapshotBudget", () => {
        it("trims each snapshot to the per-snapshot cap and counts what it stored", () => {
            const budget = TraceSnapshotBudget.forRuns([]);
            const small = { a: 1 };
            expect(budget.snapshot(small)).toBe(small);

            const trimmed = budget.snapshot({ payload: "x".repeat(900 * KB) });
            expect(bsonSize(trimmed)).toBeLessThanOrEqual(TRACE_SNAPSHOT_MAX_BYTES);
            expect(budget.spent).toBe(bsonSize(small) + bsonSize(trimmed));
        });

        it("names the used-up job budget instead of storing more", () => {
            const budget = TraceSnapshotBudget.forRuns([]);
            const snapshots = Math.ceil(TRACE_JOB_BUDGET_BYTES / TRACE_SNAPSHOT_MAX_BYTES) + 2;
            let last: Record<string, unknown> = {};
            for (let index = 0; index < snapshots; index++) { last = budget.snapshot({ payload: "x".repeat(200 * KB) }); }

            expect(budget.spent).toBeLessThanOrEqual(TRACE_JOB_BUDGET_BYTES);
            expect(last).toEqual({ [OMITTED_KEY]: "trace snapshot budget of this job (4.0 MB) is used up" });
        });

        it("continues the budget of the persisted runs on resume", () => {
            const message = "z".repeat(5 * KB);
            const persisted = [run("a", {
                inputs: { text: "x".repeat(10 * KB) },
                outputs: { text: "y".repeat(20 * KB) },
                logs: [{ level: "info", message, at: new Date() }],
            })];
            const budget = TraceSnapshotBudget.forRuns(persisted);
            expect(budget.spent).toBe(bsonSize(persisted[0].inputs) + bsonSize(persisted[0].outputs) + bsonSize(message));
        });

        it("keeps short log messages and cuts long ones to the per-snapshot cap, counting what it stored", () => {
            const budget = TraceSnapshotBudget.forRuns([]);
            expect(budget.logMessage("compensated")).toBe("compensated");

            const cut = budget.logMessage(JSON.stringify({ record: { payload: "x".repeat(2 * MB) } }));
            expect(bsonSize(cut)).toBeLessThanOrEqual(TRACE_SNAPSHOT_MAX_BYTES);
            expect(cut).toMatch(/^\{"record":\{"payload":"x+… \[truncated: string of 2\.0 MB\]$/);
            expect(budget.spent).toBe(bsonSize("compensated") + bsonSize(cut));
        });

        it("cuts log messages to about 1 KB once the job budget is used up; short ones still survive", () => {
            const budget = TraceSnapshotBudget.forRuns([]);
            const messages = Math.ceil(TRACE_JOB_BUDGET_BYTES / TRACE_SNAPSHOT_MAX_BYTES) + 2;
            let last = "";
            for (let index = 0; index < messages; index++) { last = budget.logMessage("x".repeat(200 * KB)); }

            expect(bsonSize(last)).toBeLessThanOrEqual(TRACE_LOG_EXHAUSTED_BYTES);
            expect(last).toMatch(/^x+… \[truncated: string of 200\.0 KB\]$/);
            expect(budget.logMessage("compensation failed: no permission")).toBe("compensation failed: no permission");
            // Snapshots name the used-up budget from now on.
            expect(budget.snapshot({ a: "y".repeat(2 * KB) })).toEqual({ [OMITTED_KEY]: "trace snapshot budget of this job (4.0 MB) is used up" });
        });
    });

    describe("compactJobState", () => {
        const context = (): IJobContext => ({
            trigger: { contentId: "Content__a__orders.aaaaaaaaaaaaaaaaaaaaaaaa", data: { blob: "t".repeat(3 * MB) } },
            nodes: { big: { blob: "n".repeat(17 * MB) }, small: { ok: true } },
            vars: { note: "v".repeat(2 * MB) },
            workflow: { name: "spec" },
        });

        it("trims snapshots and context, keeps identifiers, logs and compensation, and logs the note", () => {
            const source = context();
            const runs = [
                run("make", { nodeType: "workflow/data/create", compensation: { content: { _hid: "Content__a__orders.bbbbbbbbbbbbbbbbbbbbbbbb" } } }),
                run("big", { outputs: { blob: "o".repeat(MB) }, logs: [{ level: "info", message: "ran", at: new Date() }] }),
            ];
            const compacted = compactJobState(source, runs, "trimmed for the spec");

            expect(compacted.context.trigger.contentId).toBe("Content__a__orders.aaaaaaaaaaaaaaaaaaaaaaaa");
            expect(compacted.context.nodes.small).toEqual({ ok: true });
            expect(bsonSize(compacted.context.nodes.big)).toBeLessThan(4 * MB);
            expect(bsonSize(compacted.context.vars)).toBeLessThanOrEqual(MB);
            expect(compacted.context.workflow).toEqual({ name: "spec" });
            expect(compacted.nodeRuns[0].compensation).toEqual(runs[0].compensation);
            expect(bsonSize(compacted.nodeRuns[1].outputs)).toBeLessThanOrEqual(KB);
            expect(compacted.nodeRuns[1].logs.map(l => l.message)).toEqual(["ran", "trimmed for the spec"]);
            expect(Mongoose.mongo.BSON.calculateObjectSize(compacted)).toBeLessThan(8 * MB);

            // Copies only: the in-memory state stays complete.
            expect(source.nodes.big.blob).toHaveLength(17 * MB);
            expect(runs[1].logs).toHaveLength(1);
            expect(String(runs[1].outputs?.blob)).toHaveLength(MB);
        });

        it("cuts long log messages and run errors, keeps the short entries unchanged", () => {
            const at = new Date();
            const runs = [
                run("dbg", { logs: [{ level: "info", message: "d".repeat(2 * MB), at }, { level: "info", message: "compensated", at }] }),
                run("boom", { status: "failed", error: "e".repeat(MB) }),
                run("make", { error: "short", logs: [{ level: "error", message: "compensation failed: refused", at }] }),
            ];
            const compacted = compactJobState(context(), runs, "trimmed for the spec");

            const [dbg, boom, make] = compacted.nodeRuns;
            expect(dbg.logs).toHaveLength(2);
            expect(dbg.logs[0].message).toMatch(/\[truncated: string of 2\.0 MB\]$/);
            expect(bsonSize(dbg.logs[0].message)).toBeLessThanOrEqual(KB);
            expect(dbg.logs[1]).toEqual({ level: "info", message: "compensated", at });
            expect(boom.error).toMatch(/\[truncated: string of 1\.0 MB\]$/);
            expect(make.error).toBe("short");
            expect(make.logs.map(l => l.message)).toEqual(["compensation failed: refused", "trimmed for the spec"]);
            // Copies only.
            expect(runs[0].logs[0].message).toHaveLength(2 * MB);
            expect(runs[1].error).toHaveLength(MB);
        });
    });

    describe("write errors", () => {
        it("recognizes the server's and the driver's document-too-large errors, nothing else", () => {
            const server = new Mongoose.mongo.MongoServerError({
                message: "BSONObj size: 18874427 (0x120003B) is invalid. Size must be between 0 and 16793600(16MB)",
                code: 10334,
            });
            const overflow = Object.assign(new RangeError("The value of \"offset\" is out of range."), { code: "ERR_OUT_OF_RANGE" });
            const bsonError = new Error("Document is larger than the maximum size 16777216");

            expect(isDocumentTooLargeError(server)).toBe(true);
            expect(isDocumentTooLargeError(overflow)).toBe(true);
            expect(isDocumentTooLargeError(bsonError)).toBe(true);
            expect(isDocumentTooLargeError(new Error("connection reset by peer"))).toBe(false);
            expect(isDocumentTooLargeError("BSONObj size")).toBe(false);
        });

        it("describes a size error with the largest parts and passes other errors through", () => {
            const context: IJobContext = { trigger: {}, nodes: { fetch: { items: "i".repeat(2 * MB) } }, vars: {}, workflow: {} };
            const runs = [run("save", { outputs: { blob: "s".repeat(3 * MB) } }), run("save", { outputs: { blob: "s".repeat(3 * MB) } })];

            const described = describePersistError(new Error("BSONObj size: 17000000 is invalid"), context, runs);
            expect(described).toMatch(/^the job document would exceed MongoDB's 16\.0 MB document limit \(job state 8\.0 MB; largest parts: trace of save 6\.0 MB, context nodes\.fetch 2\.0 MB/);
            expect(describeJobStateSize(context, runs, 1)).toMatch(/^job state 8\.0 MB; largest parts: trace of save 6\.0 MB$/);
            expect(describePersistError(new Error("connection reset by peer"), context, runs)).toBe("connection reset by peer");
        });
    });
});
