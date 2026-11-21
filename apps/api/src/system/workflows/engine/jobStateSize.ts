import * as Mongoose from "mongoose";
import type { IJobContext, INodeRun } from "./types.js";

/**
 * @file Size limits of the persisted job state. A job is ONE MongoDB document (`workflow__jobs`)
 * holding the workflow snapshot, the context and the whole trace, and MongoDB refuses documents
 * above 16 MB. What is stored where:
 *
 *   - `context.nodes.<id>` — every top-level node's outputs, in full, once: downstream expressions
 *     and a resumed job read them. Loop children publish into a child scope that is never stored.
 *   - trace snapshots — the run's `inputs` / `outputs` (debug flag) and the observed values of
 *     decision nodes (always). These are copies for the trace view only, so they are trimmed:
 *     each to TRACE_SNAPSHOT_MAX_BYTES, all of a job together to TRACE_JOB_BUDGET_BYTES. A trimmed
 *     value shows its small fields and marks the large ones (`[omitted: …]`); downstream nodes
 *     never see the trimmed copy, they read the live context.
 *   - `compensation` — what a compensable node needs to undo its effect, always stored and never
 *     trimmed; node types keep it to identifiers (WorkflowNodeType.compensationSnapshot).
 *   - run logs — the messages node types log (a Debug node logs its whole inputs, on every loop
 *     iteration) count against the same job budget: each cut to TRACE_SNAPSHOT_MAX_BYTES, and to
 *     TRACE_LOG_EXHAUSTED_BYTES once the budget is used up. Run errors and the engine's own
 *     entries ("compensated" / "compensation failed: …") are not budgeted; only the compacted
 *     terminal state cuts long ones.
 *
 * When the state still cannot be stored (the context itself outgrows the limit, or any other
 * write error), the engine ends the job consistently: compensation, a failed status with the
 * reason, and — for the terminal write — a compacted state (compactJobState), else the status
 * alone. describeJobStateSize names the largest parts for that diagnostic.
 */

const { calculateObjectSize } = Mongoose.mongo.BSON;

/** MongoDB's hard limit for one document. */
export const MONGO_DOCUMENT_LIMIT_BYTES = 16 * 1024 * 1024;

/** One trace snapshot (a run's inputs or outputs) is trimmed to this size. */
export const TRACE_SNAPSHOT_MAX_BYTES = 64 * 1024;

/** All trace snapshots (and run log messages) of one job together; once used up, snapshots
 *  only name the budget. */
export const TRACE_JOB_BUDGET_BYTES = 4 * 1024 * 1024;

/** A run log message once the job's trace budget is used up: its start still says what happened. */
export const TRACE_LOG_EXHAUSTED_BYTES = 1024;

/** Compacted terminal state (compactJobState): per-run snapshot (and log message / run error)
 *  and context area sizes. */
const COMPACT_SNAPSHOT_BYTES = 1024;
const COMPACT_NODES_BYTES = 4 * 1024 * 1024;
const COMPACT_TRIGGER_BYTES = 1024 * 1024;
const COMPACT_VARS_BYTES = 1024 * 1024;

/** Key of the entry that stands for what a trimmed object or snapshot left out. */
export const OMITTED_KEY = "_omitted";

/** Below this share a large value is marked instead of descended into. */
const MIN_DESCEND_BYTES = 256;
/** At most this many large fields of one object are listed (descended or marked). */
const MAX_LISTED_LARGE_FIELDS = 20;
/** Room kept for the markers a trimmed object or array adds. */
const MARKER_RESERVE_BYTES = 96;
/** A value this small is kept as is: its marker would not be smaller. */
const MARKER_BYTES = 64;

/** BSON bytes a value takes as a field value (0 for undefined; unmeasurable values count 0). */
export function bsonSize(value: unknown): number {
    if (value === undefined) { return 0; }
    try {
        // A one-key wrapper document: 4 length bytes and the terminator are not the value's.
        return calculateObjectSize({ v: value }) - 5;
    } catch {
        return 0;
    }
}

export function formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024) { return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
    if (bytes >= 1024) { return `${(bytes / 1024).toFixed(1)} KB`; }
    return `${bytes} B`;
}

interface IShrunk {
    value: unknown;
    size: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object") { return false; }
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function kindOf(value: unknown): string {
    if (Array.isArray(value)) { return `array of ${value.length} items`; }
    if (isPlainObject(value)) { return `object with ${Object.keys(value).length} fields`; }
    return typeof value;
}

function marker(value: unknown, size: number): IShrunk {
    const text = `[omitted: ${kindOf(value)}, ${formatBytes(size)}]`;
    return { value: text, size: bsonSize(text) };
}

/** Field name bytes plus type byte and terminator. */
function keyBytes(key: string): number {
    return Buffer.byteLength(key, "utf8") + 2;
}

function shrinkString(value: string, budget: number, size: number): IShrunk {
    const keep = Math.max(0, budget - MARKER_RESERVE_BYTES);
    if (keep === 0) { return marker(value, size); }
    // Cut by bytes, not characters: multi-byte text must not overrun the budget.
    const head = Buffer.from(value.slice(0, keep), "utf8").subarray(0, keep).toString("utf8");
    const text = `${head}… [truncated: string of ${formatBytes(size)}]`;
    return { value: text, size: bsonSize(text) };
}

function shrinkArray(value: unknown[], budget: number, size: number): IShrunk {
    const out: unknown[] = [];
    let remaining = budget - MARKER_RESERVE_BYTES;
    let index = 0;
    for (; index < value.length; index++) {
        const itemSize = bsonSize(value[index]) + keyBytes(String(index));
        if (itemSize <= remaining) {
            out.push(value[index]);
            remaining -= itemSize;
            continue;
        }
        // The first item that does not fit is shown trimmed when there is room for it.
        if (remaining >= MIN_DESCEND_BYTES) {
            const shrunk = shrinkValue(value[index], remaining, itemSize);
            out.push(shrunk.value);
            index++;
        }
        break;
    }
    if (out.length === 0 && value.length > 0) { return marker(value, size); }
    if (index < value.length) { out.push(`[omitted: ${value.length - index} more items]`); }
    return { value: out, size: bsonSize(out) };
}

/** Smallest fields first: ids, names and flags survive, the few large values are trimmed in
 *  their share of what is left (descending, so a large record keeps its small fields) or marked.
 *  The original field order is kept. */
function shrinkObject(value: Record<string, unknown>, budget: number): IShrunk {
    const entries = Object.entries(value).map(([key, item]) => ({ key, item, size: bsonSize(item) }));
    const kept = new Map<string, unknown>();
    let remaining = budget - MARKER_RESERVE_BYTES;
    const large: typeof entries = [];
    for (const entry of [...entries].sort((a, b) => a.size - b.size)) {
        const bytes = entry.size + keyBytes(entry.key);
        if (bytes <= remaining) {
            kept.set(entry.key, entry.item);
            remaining -= bytes;
        } else {
            large.push(entry);
        }
    }
    let unlisted = 0;
    let unlistedBytes = 0;
    large.forEach((entry, index) => {
        if (index >= MAX_LISTED_LARGE_FIELDS) {
            unlisted++;
            unlistedBytes += entry.size;
            return;
        }
        const share = Math.max(0, remaining) / (Math.min(large.length, MAX_LISTED_LARGE_FIELDS) - index) - keyBytes(entry.key);
        const shrunk = entry.size <= MARKER_BYTES
            ? { value: entry.item, size: entry.size }
            : share >= MIN_DESCEND_BYTES ? shrinkValue(entry.item, share, entry.size) : marker(entry.item, entry.size);
        kept.set(entry.key, shrunk.value);
        remaining -= shrunk.size + keyBytes(entry.key);
    });
    const out: Record<string, unknown> = {};
    for (const { key } of entries) {
        if (kept.has(key)) { out[key] = kept.get(key); }
    }
    if (unlisted > 0) { out[OMITTED_KEY] = `${unlisted} more fields, ${formatBytes(unlistedBytes)}`; }
    return { value: out, size: bsonSize(out) };
}

function shrinkValue(value: unknown, budget: number, size: number = bsonSize(value)): IShrunk {
    if (size <= budget) { return { value, size }; }
    if (Array.isArray(value)) { return shrinkArray(value, budget, size); }
    if (isPlainObject(value)) { return shrinkObject(value, budget); }
    if (typeof value === "string") { return shrinkString(value, budget, size); }
    return marker(value, size);
}

/** A record trimmed to about `budget` bytes (unchanged — same reference — when it fits). The
 *  result is always a record: the top level is descended into, never replaced by a marker. */
export function shrinkRecord(record: Record<string, unknown>, budget: number): { value: Record<string, unknown>; size: number } {
    const size = bsonSize(record);
    if (size <= budget) { return { value: record, size }; }
    const shrunk = shrinkObject(record, budget);
    return { value: shrunk.value as Record<string, unknown>, size: shrunk.size };
}

/**
 * The trace snapshot budget of ONE job execution: every snapshot and run log message is trimmed
 * to TRACE_SNAPSHOT_MAX_BYTES and to what is left of TRACE_JOB_BUDGET_BYTES. Seeded from the
 * runs already persisted, so a resumed job continues its budget instead of starting a new one.
 */
export class TraceSnapshotBudget {

    private _spent: number;

    private constructor(spent: number) {
        this._spent = spent;
    }

    public static forRuns(runs: INodeRun[]): TraceSnapshotBudget {
        let spent = 0;
        for (const run of runs) {
            spent += bsonSize(run.inputs) + bsonSize(run.outputs);
            for (const entry of run.logs) { spent += bsonSize(entry.message); }
        }
        return new TraceSnapshotBudget(spent);
    }

    public get spent(): number {
        return this._spent;
    }

    /** The copy of `value` the trace stores (the value itself while it fits). */
    public snapshot(value: Record<string, unknown>): Record<string, unknown> {
        const left = TRACE_JOB_BUDGET_BYTES - this._spent;
        if (left < MIN_DESCEND_BYTES) {
            return { [OMITTED_KEY]: `trace snapshot budget of this job (${formatBytes(TRACE_JOB_BUDGET_BYTES)}) is used up` };
        }
        const { value: stored, size } = shrinkRecord(value, Math.min(TRACE_SNAPSHOT_MAX_BYTES, left));
        this._spent += size;
        return stored;
    }

    /** The log message the trace stores (the message itself while it fits): cut to
     *  TRACE_SNAPSHOT_MAX_BYTES and to what is left of the job budget, to TRACE_LOG_EXHAUSTED_BYTES
     *  once that is used up. Short messages always survive unchanged. */
    public logMessage(message: string): string {
        const size = bsonSize(message);
        const left = TRACE_JOB_BUDGET_BYTES - this._spent;
        const limit = Math.max(TRACE_LOG_EXHAUSTED_BYTES, Math.min(TRACE_SNAPSHOT_MAX_BYTES, left));
        const stored = size <= limit ? { value: message, size } : shrinkString(message, limit, size);
        this._spent += stored.size;
        return String(stored.value);
    }
}

/** A log message or run error of the compacted state: unchanged while it fits, else cut. */
function compactText(text: string): string {
    const size = bsonSize(text);
    return size <= COMPACT_SNAPSHOT_BYTES ? text : String(shrinkString(text, COMPACT_SNAPSHOT_BYTES, size).value);
}

/**
 * The state a FINISHED job stores when its full state cannot be stored: snapshots trimmed to
 * COMPACT_SNAPSHOT_BYTES, context areas trimmed (a finished job is never resumed, its context
 * only feeds the trace view — small values like `trigger.contentId`, which the once-guard
 * queries, always survive), every log entry and compensation snapshot kept — log messages and
 * run errors cut to COMPACT_SNAPSHOT_BYTES (a Debug node logs whole values on every iteration;
 * the short "compensated" / "compensation failed: …" entries survive unchanged) — and `note`
 * logged on the last run. Returns copies; the given state stays untouched.
 */
export function compactJobState(context: IJobContext, nodeRuns: INodeRun[], note: string): { context: IJobContext; nodeRuns: INodeRun[] } {
    const runs = nodeRuns.map((run): INodeRun => {
        const compact: INodeRun = { ...run, logs: run.logs.map(entry => ({ ...entry, message: compactText(entry.message) })) };
        if (run.error !== undefined) { compact.error = compactText(run.error); }
        if (run.inputs !== undefined) { compact.inputs = shrinkRecord(run.inputs, COMPACT_SNAPSHOT_BYTES).value; }
        if (run.outputs !== undefined) { compact.outputs = shrinkRecord(run.outputs, COMPACT_SNAPSHOT_BYTES).value; }
        return compact;
    });
    runs.at(-1)?.logs.push({ level: "warning", message: note, at: new Date() });

    const nodeIds = Object.keys(context.nodes);
    const perNode = COMPACT_NODES_BYTES / Math.max(1, nodeIds.length);
    const nodes: Record<string, Record<string, unknown>> = {};
    for (const id of nodeIds) { nodes[id] = shrinkRecord(context.nodes[id], perNode).value; }

    return {
        context: {
            ...context,
            trigger: shrinkRecord(context.trigger, COMPACT_TRIGGER_BYTES).value,
            nodes,
            vars: shrinkRecord(context.vars, COMPACT_VARS_BYTES).value,
        },
        nodeRuns: runs,
    };
}

/** The largest parts of a job state, for the diagnostic of a failed write: context areas
 *  (`trigger`, `vars`, `nodes.<id>`) and the trace per node id (all its runs together). */
export function describeJobStateSize(context: IJobContext, nodeRuns: INodeRun[], top = 3): string {
    const parts: Array<{ label: string; size: number }> = [
        { label: "context trigger", size: bsonSize(context.trigger) },
        { label: "context vars", size: bsonSize(context.vars) },
        ...Object.entries(context.nodes).map(([id, outputs]) => ({ label: `context nodes.${id}`, size: bsonSize(outputs) })),
    ];
    const traceByNode = new Map<string, number>();
    for (const run of nodeRuns) { traceByNode.set(run.nodeId, (traceByNode.get(run.nodeId) ?? 0) + bsonSize(run)); }
    for (const [id, size] of traceByNode) { parts.push({ label: `trace of ${id}`, size }); }

    const total = parts.reduce((sum, part) => sum + part.size, 0);
    const largest = parts.sort((a, b) => b.size - a.size).slice(0, top)
        .map(part => `${part.label} ${formatBytes(part.size)}`);
    return `job state ${formatBytes(total)}; largest parts: ${largest.join(", ")}`;
}

interface IErrorParts {
    name?: unknown;
    message?: unknown;
    code?: unknown;
    codeName?: unknown;
}

/** Errors are read structurally: the driver's serializer raises Node's own RangeError, which
 *  is not `instanceof` the Error of another realm (e.g. a test VM context). */
function errorParts(error: unknown): IErrorParts | undefined {
    return error !== null && typeof error === "object" ? error as IErrorParts : undefined;
}

/** Does the error say the document is too large to store? Covers the server's answer
 *  (BSONObjectTooLarge and the update-result variants) and the driver's client-side refusals
 *  (BSONError, and the RangeError its serializer raises when the buffer overflows). */
export function isDocumentTooLargeError(error: unknown): boolean {
    const parts = errorParts(error);
    if (!parts) { return false; }
    const { name, message, code, codeName } = parts;
    if (code === 10334 || code === 17419 || code === 17420 || codeName === "BSONObjectTooLarge") { return true; }
    if (name === "RangeError" && code === "ERR_OUT_OF_RANGE") { return true; }
    return typeof message === "string"
        && /BSONObj size|larger than the maximum|document is too large|too large to (store|serialize)/i.test(message);
}

/** The reason of a failed job-state write, for the job error and the system log. */
export function describePersistError(error: unknown, context: IJobContext, nodeRuns: INodeRun[]): string {
    if (isDocumentTooLargeError(error)) {
        return `the job document would exceed MongoDB's ${formatBytes(MONGO_DOCUMENT_LIMIT_BYTES)} document limit (${describeJobStateSize(context, nodeRuns)})`;
    }
    const message = errorParts(error)?.message;
    return typeof message === "string" ? message : String(error);
}
