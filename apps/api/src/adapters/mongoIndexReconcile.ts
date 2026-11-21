import type Mongoose from "mongoose";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import { consoleError, consoleLog } from "../system/utils/helper.js";

/**
 * @file The storage indexes herp owns on a content collection, and their reconcile: what a schema
 * wants (field indexes, the default list index, the full-text index) against what Mongo holds.
 * herp names its indexes (`herp_…`, plus the wildcard `$**_text`), so an index nobody asks for any
 * more can be told apart from one an operator made and is dropped; a changed definition is
 * rebuilt, and a failed build is reported in the system log and leaves the previous one in place.
 * The changes of all collections go to the console as one line per action.
 */

/** The prefix of every index name herp creates and therefore may drop. */
export const HERP_INDEX_PREFIX = "herp_";
/** The wildcard full-text index (`$text` fallback of entities without search) — its Mongo default name. */
export const TEXT_INDEX_NAME = "$**_text";
/** The index the default list query (tenant, newest first, not deleted) runs on. */
export const LIST_INDEX_NAME = `${HERP_INDEX_PREFIX}list_default`;

type IndexKey = Record<string, 1 | -1 | "text">;

/** An index a schema asks for. */
export interface IWantedIndex {
    name: string;
    key: IndexKey;
    unique?: boolean;
    partialFilterExpression?: Record<string, unknown>;
    /** The name the same index had before herp named its indexes (`<path>_1`), if any. */
    legacyName?: string;
}

/** An index as Mongo lists it (`collection.indexes()`), reduced to what the reconcile compares. */
interface IStoredIndex {
    name: string;
    key: Record<string, unknown>;
    unique?: boolean;
    partialFilterExpression?: Record<string, unknown>;
    /** The fields of a text index. Mongo lists them here and not in `key`. */
    weights?: Record<string, unknown>;
}

const sameKey = (a: Record<string, unknown>, b: Record<string, unknown>) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether a stored index has the wanted key. Mongo lists a text index with the key
 * `{ _fts: "text", _ftsx: 1 }` in place of its text fields, and the text fields in `weights`.
 * So a wanted text index is compared in that form.
 */
function sameKeyAs(stored: IStoredIndex, wanted: IWantedIndex): boolean {
    const textFields = Object.keys(wanted.key).filter((path) => wanted.key[path] === "text");
    if (textFields.length === 0) { return sameKey(stored.key, wanted.key); }
    const listedKey: Record<string, unknown> = {};
    for (const [path, direction] of Object.entries(wanted.key)) {
        if (direction !== "text") {
            listedKey[path] = direction;
        } else if (!("_fts" in listedKey)) {
            listedKey._fts = "text";
            listedKey._ftsx = 1;
        }
    }
    const weights = stored.weights ?? {};
    return sameKey(stored.key, listedKey)
        && Object.keys(weights).length === textFields.length
        && textFields.every((path) => weights[path] === 1);
}

const sameDefinition = (stored: IStoredIndex, wanted: IWantedIndex) =>
    sameKeyAs(stored, wanted)
    && (stored.unique === true) === (wanted.unique === true)
    && JSON.stringify(stored.partialFilterExpression ?? null) === JSON.stringify(wanted.partialFilterExpression ?? null);

const optionsOf = (index: IWantedIndex | IStoredIndex): Mongoose.mongo.CreateIndexesOptions => ({
    name: index.name,
    ...index.unique ? { unique: true } : {},
    ...index.partialFilterExpression ? { partialFilterExpression: index.partialFilterExpression } : {},
});

type ReconcileAction = "created" | "rebuilt" | "dropped";

/** One step a reconcile took or failed at, for the log. */
export interface IReconcileStep {
    action: ReconcileAction | "failed";
    index: string;
    message?: string;
}

/**
 * Brings the collection's herp indexes in line with `wanted`:
 * - a wanted index that is missing is created;
 * - one stored under its name (or its legacy `<path>_1` name) with another definition is rebuilt —
 *   dropped first (Mongo refuses a second index on the same key), and the old one restored when
 *   the new build fails (e.g. duplicates under a fresh unique flag);
 * - a `herp_…` index (or the wildcard text index) nobody asks for any more is dropped.
 * Indexes herp did not name (an operator's, `_id_`) are never touched. Every failure is logged to
 * the system log with the Mongo message; a failure never throws. It gives back the steps it took,
 * for the console line of an IndexChangeLog.
 */
export async function reconcileIndexes(collection: Mongoose.mongo.Collection, collectionName: string, wanted: ReadonlyArray<IWantedIndex>): Promise<Array<IReconcileStep>> {
    let stored: Array<IStoredIndex> = [];
    try {
        stored = (await collection.indexes()) as unknown as Array<IStoredIndex>;
    } catch {
        // the collection does not exist yet — every wanted index is created below
    }
    const steps: Array<IReconcileStep> = [];
    const wantedNames = new Set(wanted.map((index) => index.name));

    for (const index of wanted) {
        const current = stored.find((existing) => existing.name === index.name)
            ?? stored.find((existing) => existing.name === index.legacyName && sameKeyAs(existing, index));
        if (current && current.name === index.name && sameDefinition(current, index)) { continue; }
        if (current) {
            steps.push(await rebuild(collection, current, index));
        } else {
            steps.push(await create(collection, index, "created"));
        }
    }

    for (const existing of stored) {
        const ours = existing.name.startsWith(HERP_INDEX_PREFIX) || existing.name === TEXT_INDEX_NAME;
        if (!ours || wantedNames.has(existing.name)) { continue; }
        try {
            await collection.dropIndex(existing.name);
            steps.push({ action: "dropped", index: existing.name });
        } catch (error) {
            steps.push({ action: "failed", index: existing.name, message: `drop: ${(error as Error).message}` });
        }
    }

    report(collectionName, steps);
    return steps;
}

async function create(collection: Mongoose.mongo.Collection, index: IWantedIndex, action: "created" | "rebuilt"): Promise<IReconcileStep> {
    try {
        await collection.createIndex(index.key, optionsOf(index));
        return { action, index: index.name };
    } catch (error) {
        return { action: "failed", index: index.name, message: (error as Error).message };
    }
}

async function rebuild(collection: Mongoose.mongo.Collection, current: IStoredIndex, index: IWantedIndex): Promise<IReconcileStep> {
    try {
        await collection.dropIndex(current.name);
    } catch (error) {
        return { action: "failed", index: index.name, message: `drop of "${current.name}": ${(error as Error).message}` };
    }
    const step = await create(collection, index, "rebuilt");
    if (step.action === "failed") {
        // Keep what worked before: the previous definition comes back.
        try {
            await collection.createIndex(current.key as IndexKey, optionsOf(current));
            step.message = `${step.message} — the previous index "${current.name}" was restored`;
        } catch (restoreError) {
            step.message = `${step.message} — the previous index "${current.name}" could not be restored either: ${(restoreError as Error).message}`;
        }
    }
    return step;
}

/** Writes the failures of one collection and the system log entry of its dropped indexes. */
function report(collectionName: string, steps: ReadonlyArray<IReconcileStep>): void {
    for (const step of steps) {
        if (step.action !== "failed") { continue; }
        const message = `Storage index "${step.index}" on "${collectionName}" could not be built: ${step.message}`;
        consoleError(`MongoAdapter: ${message}`);
        SystemLogMessageService.getInstance().log({ message, variant: "error", source: "server", category: "data" });
    }
    const dropped = steps.filter((step) => step.action === "dropped").map((step) => step.index);
    if (dropped.length > 0) {
        SystemLogMessageService.getInstance().log({
            message: `Storage indexes no longer configured were dropped on "${collectionName}": ${dropped.join(", ")}.`,
            variant: "info",
            source: "server",
            category: "administration",
        });
    }
}

const ACTIONS: ReadonlyArray<ReconcileAction> = ["created", "rebuilt", "dropped"];

/**
 * Collects the index changes of many collections and writes one console line per action, such as
 * `MongoAdapter: indexes rebuilt on: a, b`. A boot reconciles the collections in the background,
 * so the lines come once no change came in for a second (`_quietMs`).
 */
export class IndexChangeLog {
    private readonly _collections = new Map<ReconcileAction, Set<string>>();
    private _timer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        private readonly _write: (line: string) => void = (line) => consoleLog(line),
        private readonly _quietMs: number = 1000,
    ) {}

    public add(collectionName: string, steps: ReadonlyArray<IReconcileStep>): void {
        let added = false;
        for (const step of steps) {
            if (step.action === "failed") { continue; }
            const names = this._collections.get(step.action) ?? new Set<string>();
            names.add(collectionName);
            this._collections.set(step.action, names);
            added = true;
        }
        if (!added) { return; }
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.flush(), this._quietMs);
        this._timer.unref?.();
    }

    /** Writes the collected lines now. */
    public flush(): void {
        clearTimeout(this._timer);
        this._timer = undefined;
        for (const action of ACTIONS) {
            const names = this._collections.get(action);
            if (names) { this._write(`MongoAdapter: indexes ${action} on: ${[...names].join(", ")}`); }
        }
        this._collections.clear();
    }
}
