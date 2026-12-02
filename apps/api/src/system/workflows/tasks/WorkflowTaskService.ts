import type { Readable } from "node:stream";
import { randomBytes } from "node:crypto";
import ContentService from "../../content/ContentService.js";
import EventLogService from "../../eventLogs/EventLogService.js";
import FilterService from "../../filters/FilterService.js";
import BlobService from "../../blobs/BlobService.js";
import JobStore from "../engine/JobStore.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import DataError from "../../systemLogMessages/DataError.js";
import WriteConflictError from "../../systemLogMessages/WriteConflictError.js";
import WorkflowUserFormSchema from "./WorkflowUserFormSchema.js";
import { consoleError } from "../../utils/helper.js";
import type { ISchema } from "../../schemas/ISchema.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IFilter } from "../../filters/Filter.js";
import type { JobStatus } from "../engine/types.js";
import type { Hid, ITaskFileReference, IWorkflowTaskButton, IWorkflowTaskDisplayTarget, IWorkflowTaskFileIntake, IWorkflowTaskFileWire, IWorkflowTaskPresentation, IWorkflowTaskWire as IWorkflowTaskBase, IWorkflowUserForm, WorkflowTaskDialogSize, WorkflowTaskKind, WorkflowTaskOpenOn, WorkflowTaskStatus } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { FILE_REFERENCE_KINDS, WORKFLOW_TASK_SUBMIT_KEY, parseWorkflowUserForm, workflowTaskFileIntake, workflowTaskKind } from "herp-types";

/**
 * @file Persistence primitives of workflow user tasks (permission-less; WorkflowTaskResolver
 * gates): create with kind / openOn / presentation / display target / file intake, inbox listing,
 * per-kind submission validation, submit, cancel, the files parked at a task (add, remove,
 * release once the job has ended, the GC mark of their blob keys) and the task change events on
 * the `/events` stream. Every write is optimistic: it lands only on the revision it read, so
 * concurrent writes on any number of API instances never overwrite each other.
 */

const WORKFLOW_TASK_BUNDLE = "system";
const WORKFLOW_TASK_ENTITY = "workflowTasks";

/** Attempts of one optimistic write before its conflict reaches the caller. */
const WRITE_ATTEMPTS = 5;

/** Page size of the GC mark's walk over all tasks. */
const MARK_PAGE_SIZE = 500;

/** Longest stored filename of a parked file. */
const MAX_FILENAME_LENGTH = 200;

/** Job states after which nothing consumes a task or its files anymore. */
const ENDED_JOB_STATUSES: ReadonlySet<JobStatus> = new Set<JobStatus>(["done", "failed", "cancelled", "compensated"]);

export type { WorkflowTaskStatus } from "herp-types";

/** One file uploaded to a task as the record stores it. Api-side only: the blob `key` never
 *  reaches a client (WorkflowTaskResolver projects the entries with {@link filesOf}). */
export interface IParkedTaskFile {
    /** Blob key in BlobService (content-addressed, possibly shared with an asset). */
    key: string;
    filename: string;
    contentType: string;
    size: number;
    /** Hid of the uploading user. */
    uploadedBy: string;
    /** ISO timestamp of the upload. */
    at: string;
}

/** Api-side task record: the shared wire base (herp-types) with the keys
 *  the platform types differently — hids as `Hid`, dates as `Date`, the
 *  form as its real union (base/override pattern, see IPersona). The wire's
 *  `files` is a projection; the record holds `parkedFiles` instead. */
export interface IWorkflowTaskRecord extends OverrideKeys<Omit<IWorkflowTaskBase, "files">, {
    /** Either a legacy plain field-definition map or the designer's
     *  `IWorkflowUserForm` blob — the FULL blob is stored so the inbox can
     *  render form/layout/widgets. Absent on `display` tasks. */
    formSchema?: ISchema | IWorkflowUserForm;
    assigneeRole: Hid;
    due?: Date;
    submittedBy?: Hid;
    createdAt?: Date;
    updatedAt?: Date;
}>, IValues {
    _hid: Hid;
    deleted?: boolean;
    /** Files uploaded to the task by file id; absent once released. */
    parkedFiles?: Record<string, IParkedTaskFile>;
    /** Counts every write; a write lands only on the revision it read (absent on old records = 0). */
    revision?: number;
}

/** Create command of a task (the Ask-user-input / Show-information node call): the record
 *  fields the node provides, plus the execution author. */
export interface IWorkflowTaskInput extends Pick<IWorkflowTaskRecord,
    "title" | "description" | "formSchema" | "jobId" | "nodeId" | "due" | "initialValues"> {
    /** Role hid whose holders receive the task. */
    assigneeRole: string;
    /** Ordered dialog buttons (the node's effective list) — required here,
     *  the node always passes the normalized list. */
    buttons: IWorkflowTaskButton[];
    /** How wide the dialog opens (the node's normalized setting). */
    dialogSize: WorkflowTaskDialogSize;
    /** Task kind — `form` validates a submission against `formSchema`,
     *  `display` takes no values. */
    kind: WorkflowTaskKind;
    /** Where the fresh task opens on its own (the node's normalized mode);
     *  absent when the node has no mode (legacy behaviour, see
     *  `IWorkflowTaskWire.openOn`). */
    openOn?: WorkflowTaskOpenOn;
    /** Optional native-rendering hint of a form task (already normalized). */
    presentation?: IWorkflowTaskPresentation;
    /** The record a `display` task shows (the Show information node's
     *  resolved content + Display). */
    displayTarget?: IWorkflowTaskDisplayTarget;
    /** Which files the task takes (already normalized); absent = none. */
    fileIntake?: IWorkflowTaskFileIntake;
    /** The assignees may cancel the task and with it the job (the workflow's "Cancellable" setting when the task was created). */
    cancellable?: boolean;
    /** User hid recorded as createdBy/updatedBy (the job's execution identity). */
    author: string;
}

/** A change of one optimistic write: the keys to set, `undefined` removes a key. Returning no
 *  change at all (undefined) skips the write. */
type TaskChange = Partial<Record<keyof IWorkflowTaskRecord, unknown>>;

/** The parked files of a record (an absent or broken value is none). */
function parkedFilesOf(task: Pick<IWorkflowTaskRecord, "parkedFiles">): Record<string, IParkedTaskFile> {
    const files = task.parkedFiles;
    return files && typeof files === "object" && !Array.isArray(files) ? files : {};
}

function revisionOf(task: Pick<IWorkflowTaskRecord, "revision">): number {
    return typeof task.revision === "number" && Number.isFinite(task.revision) ? task.revision : 0;
}

/** A filename safe to store and to send back in a header: no path, no control characters. */
function cleanFilename(raw: string): string {
    const name = raw.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "").trim();
    return (name.length > 0 ? name : "file").slice(0, MAX_FILENAME_LENGTH);
}

/** Bytes as megabytes for a message, with at most one decimal (`20`, `0.5`). */
function megabytes(bytes: number): string {
    return String(Math.round((bytes / (1024 * 1024)) * 10) / 10);
}

/** A content type without parameters, lower-cased. */
function bareContentType(raw: string | undefined): string {
    const type = (raw ?? "").split(";")[0].trim().toLowerCase();
    return type.length > 0 ? type : "application/octet-stream";
}

/**
 * Workflow user-task module — persistence primitives (permission-less).
 * Permission gating ("assigneeRole ∈ my roles") lives in WorkflowTaskResolver.
 * A regular content entity, so persistence goes through ContentService.
 *
 * Assignment is **per role** (mirrors notifications): one record per
 * `assigneeRole`, shared by all its users; the first submit completes the
 * task for the whole role.
 */
class WorkflowTaskService {
    private static instance: WorkflowTaskService;

    public static getInstance(): WorkflowTaskService {
        if (!WorkflowTaskService.instance) {
            WorkflowTaskService.instance = new WorkflowTaskService();
        }
        return WorkflowTaskService.instance;
    }

    /** Boot: the blob GC keeps the bytes of files parked at tasks whose job still runs. */
    public init(): void {
        BlobService.getInstance().registerReferenceCollector("workflowTasks", (referenced) => this.collectParkedBlobKeys(referenced));
    }

    private _schema() {
        return ContentService.getInstance().getContentSchemaByName(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY);
    }

    /** Best-effort change signal on the generic `/events` stream. The payload
     *  carries only the task hid + assignee role — clients holding the role
     *  re-fetch through the permission-gated REST inbox, so no task content
     *  ever travels the broadcast. `open` additionally asks online assignees
     *  to open the fill-in dialog right away (openOn `allDevices`). */
    private _emitEvent(action: "create" | "update" | "open", task: IWorkflowTaskRecord) {
        try {
            EventLogService.getInstance().emit({
                source: ["workflowTask", String(task.assigneeRole)],
                action,
                name: `workflowTask:${action}`,
                payload: { content: String(task._hid), data: String(task.assigneeRole) },
            });
        } catch {
            /* non-critical */
        }
    }

    /**
     * One optimistic write: read the record, compute the change from it, and replace the record
     * only while its revision is still the one read (counting it up). A conflict re-reads and
     * recomputes, up to {@link WRITE_ATTEMPTS} times, so `change` must depend only on the record
     * it gets and on reference data that does not change with it (it may throw to refuse the
     * write). It may be async and read such data, like the tenant zone a submission is prepared
     * with (TenantService caches it). The revision check keeps such a slower change safe. Emits
     * the update event.
     */
    private async _write(id: string, change: (task: IWorkflowTaskRecord) => TaskChange | undefined | Promise<TaskChange | undefined>): Promise<IWorkflowTaskRecord | undefined> {
        for (let attempt = 1; ; attempt++) {
            const existing = await ContentService.getInstance().getByNameAndId({
                bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id,
            });
            const task = existing.values as IWorkflowTaskRecord;
            const patch = await change(task);
            if (!patch) { return undefined; }
            const merged: IValues = { ...existing.values, ...patch, revision: revisionOf(task) + 1, updatedAt: new Date() };
            for (const [key, value] of Object.entries(patch)) {
                if (value === undefined) { delete merged[key]; }
            }
            try {
                // Built as a whole record, not as an update of `existing`: an update merges keyValue
                // fields with their previous value, so a removed file or a cleared submission would
                // come back (ContentService.update rebuilds the record the same way).
                const updated = await ContentService.getInstance().update(id, this._schema().build(merged), {
                    expect: { revision: typeof task.revision === "number" ? task.revision : undefined },
                });
                const record = updated.values as IWorkflowTaskRecord;
                this._emitEvent("update", record);
                return record;
            } catch (error) {
                if (!(error instanceof WriteConflictError) || attempt >= WRITE_ATTEMPTS) { throw error; }
            }
        }
    }

    /** Ask online assignees to open the task immediately (openOn
     *  `allDevices`, the Ask-user-input node's "direct" mode). */
    public announceDirectOpen(task: IWorkflowTaskRecord): void {
        this._emitEvent("open", task);
    }

    /** Create an open task. The correlation token lives ONLY in the job's
     *  waitState (never on the task record): task records are regular
     *  content and must not carry the resume gate. */
    public async create(input: IWorkflowTaskInput): Promise<IWorkflowTaskRecord> {
        const now = new Date();
        const values: IValues = {
            title: input.title,
            ...(input.formSchema !== undefined ? { formSchema: input.formSchema } : {}),
            kind: input.kind,
            ...(input.openOn ? { openOn: input.openOn } : {}),
            ...(input.presentation ? { presentation: input.presentation } : {}),
            ...(input.displayTarget ? { displayTarget: input.displayTarget } : {}),
            ...(input.fileIntake ? { fileIntake: input.fileIntake } : {}),
            ...(input.cancellable ? { cancellable: true } : {}),
            assigneeRole: input.assigneeRole,
            status: "open",
            jobId: input.jobId,
            nodeId: input.nodeId,
            ...(input.description ? { description: input.description } : {}),
            ...(input.due ? { due: input.due } : {}),
            buttons: input.buttons,
            dialogSize: input.dialogSize,
            ...(input.initialValues && Object.keys(input.initialValues).length > 0
                ? { initialValues: input.initialValues } : {}),
            revision: 0,
            createdBy: input.author,
            updatedBy: input.author,
            createdAt: now,
            updatedAt: now,
        };
        const created = await ContentService.getInstance().create(this._schema().build(values));
        const record = created.values as IWorkflowTaskRecord;
        this._emitEvent("create", record);
        return record;
    }

    public async getById(id: string): Promise<IWorkflowTaskRecord | undefined> {
        try {
            const content = await ContentService.getInstance().getByNameAndId({
                bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id,
            });
            return content.cloneValues() as IWorkflowTaskRecord;
        } catch (e) {
            if (e instanceof NotFoundError) { return undefined; }
            throw e;
        }
    }

    /** The open task a node already created for this job (idempotent
     *  re-suspend after a lost claim must not duplicate the task). */
    public async findOpenForNode(jobId: string, nodeId: string): Promise<IWorkflowTaskRecord | undefined> {
        const tasks = await this._list({
            jobId: { $eq: jobId },
            nodeId: { $eq: nodeId },
            status: { $eq: "open" },
        });
        return tasks[0];
    }

    /** Tasks assigned to any of the given roles (newest first). */
    public async listForRoles(roleHids: string[], status?: WorkflowTaskStatus): Promise<IWorkflowTaskRecord[]> {
        if (roleHids.length === 0) { return []; }
        return this._list({
            assigneeRole: { $in: roleHids },
            ...(status ? { status: { $eq: status } } : {}),
        });
    }

    /** All tasks created by a job (any status). */
    public async listForJob(jobId: string): Promise<IWorkflowTaskRecord[]> {
        return this._list({ jobId: { $eq: jobId } });
    }

    /**
     * Validate a submission against the task's stored form schema — a legacy
     * plain field-definition map OR the designer's `IWorkflowUserForm` blob;
     * both parse through {@link WorkflowUserFormSchema}. Throws a
     * ValidationError on failure and an Error on unreadable/broken schemas;
     * returns the validated values.
     * Public so the resolver can validate BEFORE resuming the job — a resume
     * followed by a failing validation would wake the job without completing
     * the task. Time values get the zone of `tenant` (the tenant of the run,
     * else of the submitting request), else of the default tenant.
     */
    public async validateSubmission(formSchema: ISchema | IWorkflowUserForm, values: Record<string, unknown>, tenant?: string): Promise<Record<string, unknown>> {
        return await WorkflowUserFormSchema.fromConfig(formSchema).buildInput(values, tenant) as Record<string, unknown>;
    }

    /**
     * Validate a submission by the task's kind: a `form` task (and every task
     * stored before kinds existed) validates against its form schema through
     * {@link validateSubmission}; a `display` task takes no values and yields
     * `{}` whatever was sent. A form task that takes files (file intake) and
     * has no readable form (absent or `{}`) takes no values either: its
     * submission is the files.
     */
    public async validateTaskSubmission(task: Pick<IWorkflowTaskRecord, "kind" | "formSchema" | "fileIntake">, values: Record<string, unknown>, tenant?: string): Promise<Record<string, unknown>> {
        if (workflowTaskKind(task.kind) === "display") { return {}; }
        if (workflowTaskFileIntake(task.fileIntake) && parseWorkflowUserForm(task.formSchema)?.kind === "empty") { return {}; }
        if (task.formSchema === undefined) {
            throw new Error("The workflow task has no form to validate the submission against");
        }
        return this.validateSubmission(task.formSchema, values, tenant);
    }

    /** Refuses a submission of a task that takes files while fewer than its `minFiles` are
     *  uploaded (submitting buttons only; a dismiss button completes without files). */
    public assertFilesComplete(task: Pick<IWorkflowTaskRecord, "fileIntake" | "parkedFiles">): void {
        const intake = workflowTaskFileIntake(task.fileIntake);
        if (!intake) { return; }
        const count = Object.keys(parkedFilesOf(task)).length;
        if (count < intake.minFiles) {
            throw new DataError({
                message: `This task needs at least ${intake.minFiles} file${intake.minFiles === 1 ? "" : "s"} (${count} uploaded)`,
                readableOnUi: true,
                variant: "warning",
            });
        }
    }

    /** The definition of a task's dialog button. Unknown keys fall back to
     *  the standard submit button — a stale client must never bypass
     *  validation with a made-up key. */
    public buttonDefinition(task: Pick<IWorkflowTaskRecord, "buttons">, key: string | undefined): IWorkflowTaskButton {
        const buttons = task.buttons ?? [];
        return buttons.find((button) => button.key === key)
            ?? buttons.find((button) => button.key === WORKFLOW_TASK_SUBMIT_KEY)
            ?? { key: WORKFLOW_TASK_SUBMIT_KEY, submit: true };
    }

    /** Complete an open task: validates `values` by the task's kind and
     *  requires the task's minimum of files (submitting buttons only — a
     *  dismiss button completes without values), then persists status done +
     *  values + submittedBy + button. Optimistic: a file uploaded in the
     *  meantime re-runs the checks on the record that gets sealed, so the
     *  returned record holds exactly the files the submission carries. */
    public async submit(id: string, values: Record<string, unknown>, submittedByHid: string, buttonKey?: string, tenant?: string): Promise<IWorkflowTaskRecord> {
        const record = await this._write(id, async (task) => {
            if (task.status !== "open") {
                throw new Error(`Workflow task ${id} is not open (status: ${task.status})`);
            }
            const button = this.buttonDefinition(task, buttonKey);
            const submitting = button.submit !== false;
            const validated = submitting ? await this.validateTaskSubmission(task, values, tenant) : {};
            if (submitting) { this.assertFilesComplete(task); }
            return { status: "done", values: validated, submittedBy: submittedByHid, button: button.key };
        });
        return record as IWorkflowTaskRecord;
    }

    /**
     * Undo a {@link submit} whose job could not be resumed: back to `open` while the job still
     * exists and runs (it may wait for the task again), `cancelled` once the job has ended. Leaves
     * the task alone when another write changed it since the submit.
     */
    public async reopenAfterFailedResume(sealed: IWorkflowTaskRecord): Promise<void> {
        const ended = await this.jobEnded(sealed.jobId);
        await this._write(String(sealed._hid), (task) => {
            if (revisionOf(task) !== revisionOf(sealed)) { return undefined; }
            return {
                status: ended ? "cancelled" : "open",
                values: undefined,
                submittedBy: undefined,
                button: undefined,
            };
        });
        if (ended) { await this.releaseFilesForJob(sealed.jobId); }
    }

    /** Cancel every still-open task of a job (job failed/cancelled — nothing
     *  will ever consume a submission again) and, once the job has ended,
     *  release the files parked at its tasks. Returns the number cancelled. */
    public async cancelForJob(jobId: string): Promise<number> {
        const tasks = await this.listForJob(jobId);
        let cancelled = 0;
        for (const task of tasks) {
            if (task.status !== "open") { continue; }
            const updated = await this._write(String(task._hid), (current) => (
                current.status === "open" ? { status: "cancelled" } : undefined
            ));
            if (updated) { cancelled++; }
        }
        try {
            await this.releaseFilesForJob(jobId);
        } catch (error) {
            // The GC mark releases what is left (collectParkedBlobKeys).
            consoleError(`Workflow job ${jobId}: releasing the parked task files failed`, error);
        }
        return cancelled;
    }

    // ── Files parked at a task ───────────────────────────────────────────

    /** Whether a job has ended (terminal) or no longer exists — nothing reads its tasks' files then. */
    public async jobEnded(jobId: string): Promise<boolean> {
        const job = await JobStore.getInstance().getById(jobId);
        return !job || ENDED_JOB_STATUSES.has(job.status);
    }

    /**
     * Store a file's bytes and list it on an open task that takes files. Size and count are checked
     * against the task's intake (content type and assignee are the resolver's business). The bytes
     * are written first; a refused or lost write leaves them to the blob GC — a key is never
     * deleted directly, because content-addressed keys may be shared with assets.
     */
    public async addFile(id: string, file: { data: Readable; filename: string; contentType?: string; uploadedBy: string }): Promise<{ task: IWorkflowTaskRecord; fileId: string }> {
        const handle = await BlobService.getInstance().put(file.data);
        if (handle.size === 0) {
            throw new DataError({ message: "The uploaded file is empty", readableOnUi: true, variant: "warning" });
        }
        const fileId = randomBytes(16).toString("hex");
        const entry: IParkedTaskFile = {
            key: handle.key,
            filename: cleanFilename(file.filename),
            contentType: bareContentType(file.contentType),
            size: handle.size,
            uploadedBy: file.uploadedBy,
            at: new Date().toISOString(),
        };
        const task = await this._write(id, (current) => {
            if (current.status !== "open") {
                throw new DataError({ message: `The task is no longer open (status: ${current.status})`, readableOnUi: true, variant: "warning" });
            }
            const intake = workflowTaskFileIntake(current.fileIntake);
            if (!intake) { throw new DataError({ message: "This task takes no files", readableOnUi: true, variant: "warning" }); }
            if (entry.size > intake.maxBytes) {
                throw new DataError({ message: `"${entry.filename}" is larger than ${megabytes(intake.maxBytes)} MB`, readableOnUi: true, variant: "warning" });
            }
            const files = parkedFilesOf(current);
            if (Object.keys(files).length >= intake.maxFiles) {
                throw new DataError({ message: `This task takes at most ${intake.maxFiles} file${intake.maxFiles === 1 ? "" : "s"}`, readableOnUi: true, variant: "warning" });
            }
            return { parkedFiles: { ...files, [fileId]: entry } };
        });
        return { task: task as IWorkflowTaskRecord, fileId };
    }

    /** Take a file off an open task. False when the task does not list it. */
    public async removeFile(id: string, fileId: string): Promise<boolean> {
        let found = false;
        await this._write(id, (current) => {
            if (current.status !== "open") {
                throw new DataError({ message: `The task is no longer open (status: ${current.status})`, readableOnUi: true, variant: "warning" });
            }
            const files = { ...parkedFilesOf(current) };
            found = Object.prototype.hasOwnProperty.call(files, fileId);
            if (!found) { return undefined; }
            delete files[fileId];
            return { parkedFiles: Object.keys(files).length > 0 ? files : undefined };
        });
        return found;
    }

    /** A parked file of a task with its blob key, or undefined. */
    public parkedFile(task: Pick<IWorkflowTaskRecord, "parkedFiles">, fileId: string): IParkedTaskFile | undefined {
        const files = parkedFilesOf(task);
        return Object.prototype.hasOwnProperty.call(files, fileId) ? files[fileId] : undefined;
    }

    /** The parked files of a task as the wire lists them (no blob keys), oldest first. */
    public filesOf(task: Pick<IWorkflowTaskRecord, "parkedFiles">): IWorkflowTaskFileWire[] {
        return Object.entries(parkedFilesOf(task))
            .map(([file, entry]) => ({
                file,
                filename: entry.filename,
                contentType: entry.contentType,
                size: entry.size,
                uploadedBy: entry.uploadedBy,
                at: entry.at,
            }))
            .sort((a, b) => a.at.localeCompare(b.at) || a.file.localeCompare(b.file));
    }

    /** The parked files of a task as the job reads them (Add asset input), oldest first. */
    public fileReferencesOf(task: Pick<IWorkflowTaskRecord, "_hid" | "parkedFiles">): ITaskFileReference[] {
        return this.filesOf(task).map((file) => ({
            kind: FILE_REFERENCE_KINDS.task,
            task: String(task._hid),
            file: file.file,
            filename: file.filename,
            contentType: file.contentType,
            size: file.size,
        }));
    }

    /**
     * Drop the parked files of every task of a job once the job has ended or is gone (a running or
     * waiting job keeps them: a node may still read them). Only the references go; the blob GC
     * deletes bytes nothing else holds. Idempotent. Returns the number of tasks released.
     */
    public async releaseFilesForJob(jobId: string): Promise<number> {
        if (!(await this.jobEnded(jobId))) { return 0; }
        let released = 0;
        for (const task of await this.listForJob(jobId)) {
            if (Object.keys(parkedFilesOf(task)).length === 0) { continue; }
            const updated = await this._write(String(task._hid), (current) => (
                Object.keys(parkedFilesOf(current)).length > 0 ? { parkedFiles: undefined } : undefined
            ));
            if (updated) { released++; }
        }
        return released;
    }

    /**
     * GC mark of the parked files (registered at BlobService by {@link init}): the keys of tasks
     * whose job still runs or waits are referenced. Tasks of ended or missing jobs that still list
     * files are released on the way (the safety net for a cascade that failed); a failed release
     * keeps its keys marked.
     */
    public async collectParkedBlobKeys(referenced: Set<string>): Promise<void> {
        const ended = new Map<string, boolean>();
        for await (const task of this._iterateAll()) {
            const files = Object.values(parkedFilesOf(task));
            if (files.length === 0) { continue; }
            const jobId = String(task.jobId);
            let jobEnded = ended.get(jobId);
            if (jobEnded === undefined) {
                jobEnded = await this.jobEnded(jobId);
                ended.set(jobId, jobEnded);
            }
            if (jobEnded) {
                try {
                    await this.releaseFilesForJob(jobId);
                    continue;
                } catch (error) {
                    consoleError(`Workflow job ${jobId}: releasing the parked task files failed`, error);
                }
            }
            for (const file of files) {
                if (typeof file?.key === "string" && file.key.length > 0) { referenced.add(file.key); }
            }
        }
    }

    private async *_iterateAll(): AsyncIterable<IWorkflowTaskRecord> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema()).build({ _hid: "", fields: {} });
        let skip = 0;
        while (true) {
            const page = await ContentService.getInstance().get(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY, {
                filter,
                limit: MARK_PAGE_SIZE,
                skip,
                sort: { createdAt: 1 },
            });
            for (const task of page.data) { yield task.cloneValues() as IWorkflowTaskRecord; }
            if (page.data.length < MARK_PAGE_SIZE) { return; }
            skip += MARK_PAGE_SIZE;
        }
    }

    private async _list(filterFields: IFilter["fields"]): Promise<IWorkflowTaskRecord[]> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema()).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().get(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY, {
            filter,
            sort: { createdAt: -1 },
        });
        return result.data.map((task) => task.cloneValues() as IWorkflowTaskRecord);
    }
}

export default WorkflowTaskService;
export { WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY };
