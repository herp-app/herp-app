import type { IPatchClient, PatchResult } from "herp-types";
import type User from "../../user/User.js";
import type { IWorkflowJobRecord } from "./types.js";
import Schema from "../../schemas/Schema.js";
import FieldUnknown from "../../fields/fields/FieldUnknown.js";
import SharedDocumentInstance from "../../sharedDocument/SharedDocumentInstance.js";
import { projectJobDocument } from "./jobProjection.js";
import { consoleError } from "../../utils/helper.js";

/**
 * @file The live projection of observed workflow jobs: one lazily created, server-authoritative
 * SharedDocument per job (`/workflowJob/<jobId>`) that the engine publishes persisted state
 * changes into — including the leftovers state (incomplete compensation, the effects of a job
 * cancelled or crashed after taking effect, the admin resolution) that the trace notice reads.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Socket namespace prefix — the FE joins `/workflowJob/<jobId>`. */
export const WORKFLOW_JOB_DOCUMENT_PREFIX = "workflowJob/";

/** Every key the projection publishes (see projectJobDocument). Declared as
 *  validation-free `unknown` fields: the document is a server-built read
 *  model, its real shape is IWorkflowJobRecord — the schema only exists
 *  because SharedDocumentInstance builds documents through one. Exported for
 *  the drift-guard spec: a key projectJobDocument emits but this whitelist
 *  misses would silently never reach observers. */
export const PROJECTED_KEYS = [
    "_id",
    "workflowHid",
    "workflowName",
    "bundle",
    "status",
    "concurrencyKey",
    "priority",
    "context",
    "nodeRuns",
    "waitState",
    "runAsHid",
    "triggeredByHid",
    "debug",
    "timeoutSeconds",
    "cancellationRequested",
    "error",
    "compensationIncomplete",
    "leftovers",
    "compensationResolvedAt",
    "compensationResolvedByHid",
    "createdAt",
    "updatedAt",
    "startedAt",
    "endedAt",
] as const;

class WorkflowJobDocumentSchema extends Schema {
    constructor() {
        super("WorkflowJob");
        for (const name of PROJECTED_KEYS) {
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
 * The live document of one observed job. Server-authoritative and read-only
 * for clients: every client patch is rejected and answered with a full
 * resync — the engine is the only writer (via applyServerUpdate).
 */
export class WorkflowJobDocument extends SharedDocumentInstance {
    constructor(jobId: string) {
        super(`${WORKFLOW_JOB_DOCUMENT_PREFIX}${jobId}`, new WorkflowJobDocumentSchema());
    }

    public override async patch(_patch: IPatchClient, user: User): Promise<PatchResult> {
        this.users.get(user._hid.toString())?.syncDocument();
        return "rejected";
    }
}

/**
 * Lazy SharedDocument projections of workflow jobs, so clients follow a job
 * live instead of polling REST. An instance exists ONLY while a job is observed:
 * created on the first socket join (WorkflowResolver.joinJobDocument),
 * deleted when the last observer disconnects (namespace calls delete()).
 * MongoDB stays the source of truth — publish() mirrors already-persisted
 * state into the document and is a no-op without an instance.
 *
 * Deliberately imports nothing from the engine (Engine/JobStore/RunnerHost):
 * the engine calls INTO this app, never the other way around.
 *
 * KNOWN LIMIT (multi-instance live sync): this projection is PROCESS-LOCAL —
 * observers joined to THIS API process only see publish() calls made in the
 * same process. Today that holds because the embedded RunnerHost executes
 * jobs in the API process; extracting the runner into its own app (or
 * running several API instances) requires a cross-process channel (e.g. a
 * change stream or bus) feeding publish() before the live view stays correct.
 */
class JobDocumentService {
    private static instance: JobDocumentService;

    private _documents: Map<string, WorkflowJobDocument> = new Map();

    public static getInstance(): JobDocumentService {
        if (!JobDocumentService.instance) {
            JobDocumentService.instance = new JobDocumentService();
        }
        return JobDocumentService.instance;
    }

    private constructor() {}

    /** The live document for a job — created lazily on the first join. */
    public getOrCreate(jobId: string): WorkflowJobDocument {
        const existing = this._documents.get(jobId);
        if (existing) {
            return existing;
        }
        const doc = new WorkflowJobDocument(jobId);
        doc.onDelete(() => {
            this._documents.delete(jobId);
        });
        this._documents.set(jobId, doc);
        return doc;
    }

    public get(jobId: string): WorkflowJobDocument | undefined {
        return this._documents.get(jobId);
    }

    /** True while at least one observer keeps the job's document alive. */
    public isObserved(jobId: string): boolean {
        return this._documents.has(jobId);
    }

    /**
     * Mirror a persisted job state into its live document. No-op unless the
     * job is observed (an instance only exists between the first join and
     * the last disconnect). The record is projected before it touches the
     * document: waitState token stripped, milestone-vs-debug level applied
     * (see projectJobDocument). Never throws — engine execution must never
     * be affected by the live view.
     */
    public publish(job: IWorkflowJobRecord): void {
        try {
            const doc = this._documents.get(job._id);
            if (!doc) {
                return;
            }
            doc.applyServerUpdate(projectJobDocument(job));
        } catch (e) {
            consoleError(`JobDocumentService: publishing job ${job._id} failed`, e);
        }
    }
}

export default JobDocumentService;
