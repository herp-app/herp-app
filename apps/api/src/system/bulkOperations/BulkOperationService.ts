import type { BulkOperationAction, IBulkDryRunResult, IBulkFieldOperation, IBulkOperationRecordError, IBulkOperationRequest, IBulkOperationStartResponse, IValues as IValuesBase } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type ContentSchema from "../content/ContentSchema.js";
import ContentService from "../content/ContentService.js";
import SchemaCache from "../schemas/SchemaCache.js";
import { ValidationMode } from "../schemas/ISchema.js";
import ValidationError from "../schemas/ValidationError.js";
import SystemLogMessageError from "../systemLogMessages/SystemLogMessageError.js";
import { consoleError } from "../utils/helper.js";
import BulkOperationFormSchema from "./BulkOperationFormSchema.js";
import BulkOperationDocumentService from "./BulkOperationDocument.js";
import { computeBulkPatch } from "./bulkOperationAppliers.js";

/** Upper bound of records one run may touch. */
export const BULK_MAX_HIDS = 5000;
/** Default dry-run sample size. */
export const BULK_DEFAULT_SAMPLE = 10;
const BULK_MAX_SAMPLE = 100;

/**
 * What a run does per record. The callbacks are the resolver's per-record
 * paths (permissions, masking, validation, events) — the service never writes
 * or deletes itself.
 */
export type BulkRunAction =
    | { kind: "update"; operations: IBulkFieldOperation[]; update: (id: string, patch: IValues) => Promise<unknown> }
    | { kind: "delete"; remove: (id: string) => Promise<unknown> };

export interface BulkRunArgs {
    runId: string;
    bundle: string;
    entity: string;
    actor: string;
    hids: string[];
    action: BulkRunAction;
}

function errorOf(hid: string, e: unknown): IBulkOperationRecordError {
    if (e instanceof ValidationError) {
        return { hid, message: e.errorText, field: e.path.join(".") };
    }
    return { hid, message: e instanceof Error ? e.message : String(e) };
}

/**
 * Bulk edits of many records with the same field operations.
 *
 * Mechanics only — the offer (schema), the preview (dry run) and the run loop.
 * Permissions and the actual write live in the resolver, which hands its
 * per-record update path in as a callback (see {@link BulkRunArgs.update}); so
 * every written record goes through exactly the path a single form save takes.
 */
class BulkOperationService {
    private static instance: BulkOperationService;

    private _formSchemas: BulkOperationFormSchema[] = [];
    private _running: Set<string> = new Set();

    private constructor() {}

    public static getInstance(): BulkOperationService {
        if (!BulkOperationService.instance) {
            BulkOperationService.instance = new BulkOperationService();
        }
        return BulkOperationService.instance;
    }

    public getBulkFormSchema(schema: ContentSchema): BulkOperationFormSchema {
        const cached = this._formSchemas.find(s => s.name === "BulkOperationForm" + schema.name);
        if (cached) {
            return cached;
        }
        const formSchema = new BulkOperationFormSchema(schema);
        this._formSchemas.push(formSchema);
        return formSchema;
    }

    /** Drop a cached offer, e.g. when an entity definition changed. */
    public invalidate(schemaName?: string): void {
        this._formSchemas = schemaName
            ? this._formSchemas.filter(s => s.name !== "BulkOperationForm" + schemaName)
            : [];
    }

    public assertRequest(request: Pick<IBulkOperationRequest, "hids" | "operations" | "action">): void {
        const { hids, operations } = request;
        if (!Array.isArray(hids) || hids.length === 0) {
            throw new SystemLogMessageError({ message: "Select at least one entry", category: "validation" });
        }
        if (hids.length > BULK_MAX_HIDS) {
            throw new SystemLogMessageError({ message: `A bulk operation may touch at most ${BULK_MAX_HIDS} entries`, category: "validation" });
        }
        if ((request.action ?? "update") === "update" && (!Array.isArray(operations) || operations.length === 0)) {
            throw new SystemLogMessageError({ message: "Add at least one operation", category: "validation" });
        }
    }

    /**
     * Preview: the first `sample` records — with the operations applied and
     * validated exactly like an update would, or (delete) as they are, so the
     * user sees what goes. Nothing is written.
     */
    public async dryRun(args: { bundle: string; entity: string; hids: string[]; action: BulkOperationAction; operations?: IBulkFieldOperation[]; sample?: number }): Promise<IBulkDryRunResult> {
        const { bundle, entity, hids, action } = args;
        const operations = args.operations ?? [];
        const sample = Math.min(Math.max(1, args.sample ?? BULK_DEFAULT_SAMPLE), BULK_MAX_SAMPLE);
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const definition = schema.getDefinition();
        const schemaCache = new SchemaCache();

        const result: IBulkDryRunResult = { data: [], length: hids.length, changes: {}, errors: [] };

        for (const hid of hids.slice(0, sample)) {
            try {
                const loaded = await ContentService.getInstance().getByNameAndId({ bundle, entity, id: hid, validationOptions: { validationMode: ValidationMode.saveLoad } });
                const current = loaded.cloneValues();
                if (action === "delete") {
                    result.data.push(current as IValuesBase);
                    continue;
                }
                const { patch, changes } = computeBulkPatch(definition, current, operations);
                const prepared = await schema.prepare(patch, current);
                const built = schema.build(patch, current, { prepared, schemaCache });
                result.data.push(built.cloneValues() as IValuesBase);
                result.changes[hid] = changes;
            } catch (e) {
                result.errors.push(errorOf(hid, e));
            }
        }

        return result;
    }

    /**
     * Start a run. Answers as soon as the run is registered; progress is
     * published on the run's shared document. Records are processed one after
     * another and a failing record never stops the others — there is no
     * rollback (the backup is the rollback).
     */
    public run(args: BulkRunArgs): IBulkOperationStartResponse {
        const { runId, bundle, entity, actor, hids, action } = args;
        const documents = BulkOperationDocumentService.getInstance();

        if (this._running.has(runId) || documents.getRun(runId)) {
            throw new SystemLogMessageError({ message: `A bulk operation with the id ${runId} already exists`, category: "validation" });
        }

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const definition = schema.getDefinition();

        this._running.add(runId);
        documents.start({ runId, action: action.kind, bundle, entity, actor, total: hids.length });

        // Deliberately not awaited: the request answers with the run id, the
        // loop continues on the server, the client follows the document.
        (async () => {
            try {
                for (const hid of hids) {
                    try {
                        if (action.kind === "delete") {
                            await action.remove(hid);
                        } else {
                            const loaded = await ContentService.getInstance().getByNameAndId({ bundle, entity, id: hid, validationOptions: { validationMode: ValidationMode.saveLoad } });
                            const { patch } = computeBulkPatch(definition, loaded.cloneValues(), action.operations);
                            await action.update(hid, patch);
                        }
                        documents.record(runId);
                    } catch (e) {
                        documents.record(runId, errorOf(hid, e));
                    }
                }
                documents.finish(runId, "done");
            } catch (e) {
                consoleError(`BulkOperationService: run ${runId} failed`, e);
                documents.finish(runId, "failed", e instanceof Error ? e.message : String(e));
            } finally {
                this._running.delete(runId);
            }
        })();

        return { runId, total: hids.length };
    }
}

export default BulkOperationService;
