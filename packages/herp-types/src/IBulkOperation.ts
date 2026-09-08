import type { BulkOperationKey } from "./bulkOperations.js";
import type { IValues } from "./general.js";

/** What a bulk run does with the selected entries: apply field operations, or delete them. */
export type BulkOperationAction = "update" | "delete";

/** One field edit of a bulk operation: which field, how, and with what. */
export interface IBulkFieldOperation {
    /** Dotted field path as the bulk schema names it (`address.street`). */
    field: string;
    operation: BulkOperationKey;
    /** The operand — absent for value-less operations (`clear`). */
    value?: unknown;
}

/**
 * Body of `POST /content/:bundle/:entity/bulk`. A dry run answers with an
 * {@link IBulkDryRunResult} for the first `sample` hids and writes nothing;
 * a real run answers immediately with its `runId` and publishes progress on
 * the `bulkOperation/<runId>` shared document ({@link IBulkOperationRun}).
 */
export interface IBulkOperationRequest {
    /** Default `update`. A `delete` run needs no operations; its dry run
     *  previews the entries that would be deleted. */
    action?: BulkOperationAction;
    hids: string[];
    /** Required for `update`, ignored for `delete`. */
    operations?: IBulkFieldOperation[];
    dryRun: boolean;
    /** Dry run only: how many of the hids to preview (default 10). */
    sample?: number;
    /** Real run only: client-generated id so the caller can join the progress
     *  document BEFORE the run starts. */
    runId?: string;
}

export interface IBulkOperationRecordError {
    hid: string;
    message: string;
    field?: string;
}

/** One previewed record: the values after the operations, plus what changed. */
export interface IBulkDryRunChange {
    before: unknown;
    after: unknown;
}

export interface IBulkDryRunResult {
    /** The sample, values AFTER the operations (validated, not written). Records
     *  whose validation failed are listed in `errors` and omitted here. */
    data: IValues[];
    /** How many records the real run would touch (all hids, not the sample). */
    length: number;
    /** Per hid, per touched field path: the before/after pair. */
    changes: Record<string, Record<string, IBulkDryRunChange>>;
    errors: IBulkOperationRecordError[];
}

export interface IBulkOperationStartResponse {
    runId: string;
    total: number;
}

export type BulkOperationRunStatus = "running" | "done" | "failed";

/**
 * The live state of one bulk run, published as a SharedDocument under
 * `bulkOperation/<runId>` while it runs and kept afterwards so a late observer
 * still sees what happened and which records failed.
 */
export interface IBulkOperationRun {
    runId: string;
    action: BulkOperationAction;
    bundle: string;
    entity: string;
    /** hid of the user who started the run. */
    actor: string;
    status: BulkOperationRunStatus;
    total: number;
    done: number;
    failed: number;
    errors: IBulkOperationRecordError[];
    /** Epoch milliseconds; a plain number survives the document wire unchanged. */
    startedAt: number;
    endedAt?: number;
    /** Set when the run as a whole failed (not a single record). */
    error?: string;
}
