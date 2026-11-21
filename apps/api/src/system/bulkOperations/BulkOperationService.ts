import type { BulkOperationAction, IBulkDryRunResult, IBulkFieldOperation, IBulkOperationRecordError, IBulkOperationRequest, IBulkOperationStartResponse, IValues as IValuesBase } from "herp-types";
import { BULK_EXCLUDED_FIELD_NAMES } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import type ContentSchema from "../content/ContentSchema.js";
import ContentService from "../content/ContentService.js";
import _ from "lodash";
import SchemaCache from "../schemas/SchemaCache.js";
import { ValidationMode } from "../schemas/ISchema.js";
import ValidationError from "../schemas/ValidationError.js";
import SystemLogMessageError from "../systemLogMessages/SystemLogMessageError.js";
import { consoleError } from "../utils/helper.js";
import BulkOperationFormSchema, { BULK_PATH_DELIMITER } from "./BulkOperationFormSchema.js";
import BulkOperationDocumentService from "./BulkOperationDocument.js";
import { computeBulkPatch } from "./bulkOperationAppliers.js";
import { sensitivePaths, stripSensitive } from "../utils/sensitiveValues.js";
import { referencesAsHids, referencesAsStored } from "../schemas/SchemaUtils.js";
import type { ISchema, RecordReader } from "../schemas/ISchema.js";

/**
 * @file Bulk operations: the offer of a content type (which operations each field takes), the dry
 * run that previews the operations on a sample without writing, and the run loop that hands each
 * record to the resolver's own update or delete path. A preview builds its patch as an update
 * would, with a record the operands carry populated reduced to its hid first (see referencesAsHids),
 * so the preview shows what the run's update would store; its preparation pass follows what the
 * record would store, a serial's record path as the caller reads it (see referencesAsStored and the
 * resolver's `readRecord`), as a pass for a stored record, as the run's update does. The change of
 * a field that holds a credential, also a list or a keyValue with one in its items, shows that the
 * field changes, never its values. A request is checked against the offer first (assertOffered):
 * the server takes only the fields and operations the form shows.
 */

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

/**
 * The caller's view of a read — field mask and guarded-entity projection — handed in by the
 * resolver for the dry-run preview. Credentials are stripped by the service itself, before it.
 * `values` is what the preview shows (the record after the change), `stored` the record as it is
 * stored: whether the caller may see the record at all is judged on the stored one, so a change
 * cannot bring a record into the caller's reach (setting `createdBy` to themselves, or a state
 * their read filter admits) and show it.
 */
export type BulkPreviewProjection = (values: IValues, stored: IValues) => IValues;

/**
 * The resolver's per-record gate of a real run, applied by the dry run to each stored record
 * before it is previewed: it throws for a record the run would refuse (one the caller may not
 * update or delete), and the preview lists that record as an error instead.
 */
export type BulkPreviewGate = (stored: IValues) => void;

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

    /**
     * The bulk form schema per content schema instance. A field or entity change and a
     * configuration reload build new ContentSchema instances (ContentService.refreshSchema,
     * reload), so a changed entity gets a new offer by itself and the old one is dropped with its
     * schema. The server checks bulk requests against this offer (assertOffered), so it must
     * never be older than the schema.
     */
    private _formSchemas = new WeakMap<ContentSchema, BulkOperationFormSchema>();
    private _running: Set<string> = new Set();

    private constructor() {}

    public static getInstance(): BulkOperationService {
        if (!BulkOperationService.instance) {
            BulkOperationService.instance = new BulkOperationService();
        }
        return BulkOperationService.instance;
    }

    public getBulkFormSchema(schema: ContentSchema): BulkOperationFormSchema {
        const cached = this._formSchemas.get(schema);
        if (cached) {
            return cached;
        }
        const formSchema = new BulkOperationFormSchema(schema);
        this._formSchemas.set(schema, formSchema);
        return formSchema;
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
        // The system fields every record carries are the server's, as on a single save: the form
        // never offers them, and a request naming one is refused, so a bulk edit can neither hand
        // records to another owner (createdBy names the owner own grants reach) nor rewrite the
        // audit trail.
        const systemField = (Array.isArray(operations) ? operations : [])
            .map((operation) => String(operation?.field ?? "").split(BULK_PATH_DELIMITER).filter(Boolean)[0])
            .find((field) => field !== undefined && BULK_EXCLUDED_FIELD_NAMES.includes(field));
        if (systemField) {
            const message = `The field ${systemField} cannot be edited in bulk`;
            throw new ValidationError({ path: [systemField], message, errorText: message });
        }
    }

    /**
     * Refuses an operation the bulk form does not offer. `blocks` are the offered blocks, keyed by
     * field path, as the resolver serves them to the caller. A path must be one of their own keys,
     * and the operation one of the own keys of its block. So a path named like a JavaScript built-in
     * (`__proto__`, `toString`), a field type the form leaves out, a path below a list or a keyValue
     * and an operation the field does not take are all refused with a 400.
     */
    public assertOffered(blocks: ISchema, operations: ReadonlyArray<IBulkFieldOperation>): void {
        const isOwn = (object: unknown, key: string): boolean =>
            object !== null && typeof object === "object" && Object.prototype.hasOwnProperty.call(object, key);
        for (const operation of operations) {
            const field = String(operation?.field ?? "");
            const path = field.split(BULK_PATH_DELIMITER).filter(Boolean);
            if (!isOwn(blocks, field)) {
                const message = `The field ${field} cannot be edited in bulk`;
                throw new ValidationError({ path, message, errorText: message });
            }
            const name = String(operation.operation ?? "");
            const block: unknown = blocks[field];
            const offered = isOwn(block, "fields") ? (block as { fields: unknown }).fields : undefined;
            if (!isOwn(offered, name)) {
                const message = `The operation ${name} is not offered for the field ${field}`;
                throw new ValidationError({ path, message, errorText: message });
            }
        }
    }

    /**
     * Preview: the first `sample` records — with the operations applied and
     * validated exactly like an update would, or (delete) as they are, so the
     * user sees what goes. Nothing is written.
     *
     * The preview is a read and leaves the core like one: no credential (a field
     * flagged `sensitive`) is in a record or in a change's before/after, and the
     * caller's own read view applies through `project` when the resolver hands it in —
     * to the records and to the changes alike: a change on a field the caller cannot
     * read shows that the field changes, never its values. A record the resolver's
     * `admit` gate refuses is listed as an error, as the real run would list it.
     * The preparation pass reads the records a serial's record path follows
     * through `readRecord`, the caller's read, when the resolver hands it in (a
     * dynamic document's schema source with system context, as on the run), and
     * gets the patch with every reference as its stored hid: a
     * reference of a type its field does not take lists the record as an error.
     * Like the run's update it is a pass for a stored record (`existingRecord`).
     */
    public async dryRun(args: { bundle: string; entity: string; hids: string[]; action: BulkOperationAction; operations?: IBulkFieldOperation[]; sample?: number; project?: BulkPreviewProjection; admit?: BulkPreviewGate; readRecord?: RecordReader }): Promise<IBulkDryRunResult> {
        const { bundle, entity, hids, action } = args;
        const operations = args.operations ?? [];
        const sample = Math.min(Math.max(1, args.sample ?? BULK_DEFAULT_SAMPLE), BULK_MAX_SAMPLE);
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const definition = schema.getDefinition();
        const schemaCache = new SchemaCache();
        const preview = (values: IValues, stored: IValues): IValuesBase => {
            const stripped = stripSensitive(schema, values);
            return (args.project ? args.project(stripped, stored) : stripped) as IValuesBase;
        };
        // Operation fields are delimiter-joined schema paths. A change on a credential, on a field
        // that holds one (a list of documents with one, a keyValue) or on a part of one shows that
        // the field changes, never its values.
        const sensitiveFields = sensitivePaths(schema).map((path) => path.join(BULK_PATH_DELIMITER));
        const touchesSensitive = (field: string): boolean => sensitiveFields.some((sensitive) =>
            sensitive === field || sensitive.startsWith(field + BULK_PATH_DELIMITER) || field.startsWith(sensitive + BULK_PATH_DELIMITER));

        const result: IBulkDryRunResult = { data: [], length: hids.length, changes: {}, errors: [] };

        for (const hid of hids.slice(0, sample)) {
            try {
                const loaded = await ContentService.getInstance().getByNameAndId({ bundle, entity, id: hid, validationOptions: { validationMode: ValidationMode.saveLoad } });
                const current = loaded.cloneValues();
                args.admit?.(current);
                if (action === "delete") {
                    result.data.push(preview(current, current));
                    continue;
                }
                const { patch: payload, changes } = computeBulkPatch(definition, current, operations);
                // A record an operand carries populated is previewed as its hid, as the real run's
                // update (the resolver's update path) writes it.
                const patch = referencesAsHids(schema, payload);
                const prepared = await schema.prepare(referencesAsStored(schema, patch), current, { readRecord: args.readRecord, existingRecord: true });
                const built = schema.build(patch, current, { prepared, schemaCache });
                const shownAfter = preview(built.cloneValues(), current);
                // The caller's view of the record before the change: a field it shows neither
                // before nor after is one the caller cannot read (or one that stays empty).
                const shownBefore = args.project ? preview(current, current) : undefined;
                result.data.push(shownAfter);
                result.changes[hid] = _.mapValues(changes, (change, field) => {
                    const path = field.split(BULK_PATH_DELIMITER).filter(Boolean);
                    const hidden = touchesSensitive(path.join(BULK_PATH_DELIMITER))
                        || (shownBefore !== undefined && !_.has(shownBefore, path) && !_.has(shownAfter, path));
                    return hidden ? { before: null, after: null } : change;
                });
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
