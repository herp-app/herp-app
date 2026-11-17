import type { IPatchClient, PatchResult, IBulkOperationRun, IBulkOperationRecordError, BulkOperationRunStatus } from "herp-types";
import type User from "../user/User.js";
import Schema from "../schemas/Schema.js";
import FieldUnknown from "../fields/fields/FieldUnknown.js";
import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance.js";
import { consoleError } from "../utils/helper.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Socket namespace prefix — the frontend joins `/bulkOperation/<runId>`. */
export const BULK_OPERATION_DOCUMENT_PREFIX = "bulkOperation/";

/** How many finished runs stay readable after the fact. */
const RUNS_KEPT = 50;
/** How many failed records a run lists — beyond that only the count grows. */
const ERRORS_KEPT = 500;
/** Progress publishes are coalesced to this interval; the final state always goes out. */
const PUBLISH_INTERVAL_MS = 150;

/** Keys the document publishes. A key missing here would silently never reach an observer. */
const PUBLISHED_KEYS = [
    "runId",
    "action",
    "bundle",
    "entity",
    "actor",
    "status",
    "total",
    "done",
    "failed",
    "errors",
    "startedAt",
    "endedAt",
    "error",
] as const;

class BulkOperationDocumentSchema extends Schema {
    constructor() {
        super("BulkOperationRun");
        for (const name of PUBLISHED_KEYS) {
            this.setField(name, new FieldUnknown({
                type: "field",
                bundle: BUNDLE,
                fieldType: "unknown",
                name,
                label: name,
                optional: true,
            }));
        }
    }
}

/**
 * The live document of one observed bulk run. Server-authoritative and read-only for
 * clients: a client patch is rejected and answered with a full resync — the run is the
 * only writer.
 */
export class BulkOperationDocument extends SharedDocumentInstance {
    constructor(runId: string) {
        super(`${BULK_OPERATION_DOCUMENT_PREFIX}${runId}`, new BulkOperationDocumentSchema());
    }

    public override async patch(_patch: IPatchClient, user: User): Promise<PatchResult> {
        this.users.get(user._hid.toString())?.syncDocument();
        return "rejected";
    }
}

/**
 * Live view of bulk runs, following the app-install projection.
 *
 * The *document* exists only while someone watches (created on the first socket join,
 * dropped when the last observer leaves); the *run state* is kept per run beyond that —
 * bounded to the last {@link RUNS_KEPT} — so opening the progress after the fact still
 * shows what happened and which records failed.
 *
 * Publishing never throws: a broken live view must not be able to break a run.
 *
 * KNOWN LIMIT, inherited from the same pattern: this projection is process-local.
 */
class BulkOperationDocumentService {
    private static instance: BulkOperationDocumentService;

    private _documents: Map<string, BulkOperationDocument> = new Map();
    private _runs: Map<string, IBulkOperationRun> = new Map();
    private _publishTimers: Map<string, NodeJS.Timeout> = new Map();

    public static getInstance(): BulkOperationDocumentService {
        if (!BulkOperationDocumentService.instance) {
            BulkOperationDocumentService.instance = new BulkOperationDocumentService();
        }
        return BulkOperationDocumentService.instance;
    }

    private constructor() {}

    /** The live document for a run — created lazily on the first join. */
    public getOrCreate(runId: string): BulkOperationDocument {
        const existing = this._documents.get(runId);
        if (existing) {
            return existing;
        }
        const doc = new BulkOperationDocument(runId);
        doc.onDelete(() => {
            this._documents.delete(runId);
        });
        this._documents.set(runId, doc);
        return doc;
    }

    /** The known state of a run, if there is one. Used to seed a joining observer. */
    public getRun(runId: string): IBulkOperationRun | undefined {
        return this._runs.get(runId);
    }

    /** Begin a run. */
    public start(run: Pick<IBulkOperationRun, "runId" | "action" | "bundle" | "entity" | "actor" | "total">): void {
        this._runs.set(run.runId, {
            ...run,
            status: "running",
            done: 0,
            failed: 0,
            errors: [],
            startedAt: Date.now(),
        });
        this._trimRuns();
        this._publish(run.runId, true);
    }

    /** One processed record — succeeded, or failed with the given error. */
    public record(runId: string, error?: IBulkOperationRecordError): void {
        this._update(runId, (run) => {
            if (error) {
                run.failed += 1;
                if (run.errors.length < ERRORS_KEPT) {
                    run.errors.push(error);
                }
            } else {
                run.done += 1;
            }
        }, false);
    }

    public finish(runId: string, status: BulkOperationRunStatus, error?: string): void {
        this._update(runId, (run) => {
            run.status = status;
            run.endedAt = Date.now();
            if (error) { run.error = error; }
        }, true);
    }

    private _update(runId: string, mutate: (run: IBulkOperationRun) => void, immediate: boolean): void {
        const run = this._runs.get(runId);
        if (!run) {
            return;
        }
        try {
            mutate(run);
        } catch (e) {
            consoleError("BulkOperationDocumentService: updating the run failed", e);
            return;
        }
        this._publish(runId, immediate);
    }

    /** Keep only the most recent finished runs (running ones always stay). */
    private _trimRuns(): void {
        const finished = [...this._runs.values()].filter(run => run.status !== "running");
        if (finished.length <= RUNS_KEPT) { return; }
        finished.sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0));
        for (const run of finished.slice(0, finished.length - RUNS_KEPT)) {
            this._runs.delete(run.runId);
        }
    }

    /** Mirror the run into its document — coalesced, unless `immediate`. No-op while nobody watches. */
    private _publish(runId: string, immediate: boolean): void {
        const pending = this._publishTimers.get(runId);
        if (immediate) {
            if (pending) {
                clearTimeout(pending);
                this._publishTimers.delete(runId);
            }
            this._publishNow(runId);
            return;
        }
        if (pending) {
            return;
        }
        this._publishTimers.set(runId, setTimeout(() => {
            this._publishTimers.delete(runId);
            this._publishNow(runId);
        }, PUBLISH_INTERVAL_MS));
    }

    private _publishNow(runId: string): void {
        try {
            const doc = this._documents.get(runId);
            const run = this._runs.get(runId);
            if (!doc || !run) {
                return;
            }
            // Structured clone: the document keeps the values, the run stays ours to mutate.
            doc.applyServerUpdate(JSON.parse(JSON.stringify(run)));
        } catch (e) {
            consoleError(`BulkOperationDocumentService: publishing ${runId} failed`, e);
        }
    }
}

export default BulkOperationDocumentService;
