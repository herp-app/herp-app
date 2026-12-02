import type { Readable } from "node:stream";
import type { IWorkflowTaskFileWire } from "herp-types";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { IWorkflowTaskRecord, WorkflowTaskStatus } from "../system/workflows/tasks/WorkflowTaskService.js";
import type { IWorkflowJobRecord } from "../system/workflows/engine/types.js";
import { workflowTaskFileIntake, workflowTaskFileIntakeAccepts } from "herp-types";
import WorkflowTaskService from "../system/workflows/tasks/WorkflowTaskService.js";
import JobStore from "../system/workflows/engine/JobStore.js";
import JobDocumentService from "../system/workflows/engine/JobDocumentService.js";
import RunnerHost from "../system/workflows/engine/RunnerHost.js";
import BlobService from "../system/blobs/BlobService.js";
import { BlobNotFoundError } from "../system/blobs/BlobStorageAdapter.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import DataError from "../system/systemLogMessages/DataError.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";
import User from "../system/user/User.js";
import EventLogResolver from "./EventLogResolver.js";
import { cancelJobRun } from "../system/workflows/engine/cancelJobRun.js";

/**
 * @file Permission layer of workflow user tasks: the self-scoped inbox (tasks of the caller's
 * roles), single-task reads, the submit that validates by task kind, seals the task and wakes the
 * job, the cancel of a task of a cancellable workflow (which cancels the whole job), and the files
 * an assignee uploads to a task that takes files (upload, remove, read).
 */

/** Inbox view of a task: the record without its stored file entries (their blob keys never
 *  leave the API) and revision, plus `files` on a task that takes files. The correlation token
 *  lives only in the job's waitState and is never part of the task record. */
export type IWorkflowTaskInboxRecord = Omit<IWorkflowTaskRecord, "parkedFiles" | "revision"> & { files?: IWorkflowTaskFileWire[] };

/** The bytes of a file parked at a task, for the file route. */
export interface IWorkflowTaskFileStream {
    stream: Readable;
    filename: string;
    contentType: string;
    size: number;
}

/**
 * Permission layer for workflow user tasks. WorkflowTaskService is
 * permission-less; this resolver scopes every read/act to the caller's own
 * roles — a task is assigned to a role, so a user may only see/submit tasks
 * whose `assigneeRole` is one of their roles.
 *
 * Deliberately NO global permissions: the inbox is self-scoped by design
 * (like the notification bell, every user has one), so no admin-grantable
 * `WorkflowTask` permission is registered — role ownership IS the gate.
 * The same holds for the files of a task: only its assignees upload, remove
 * and read them.
 */
class WorkflowTaskResolver {
    private static instance: WorkflowTaskResolver;

    private constructor() {
        // A task event (source `["workflowTask", <assignee role>]`) reaches the members of the
        // assignee role only, as the inbox does.
        EventLogResolver.getInstance().registerEventGuard("workflowTask", (_viewer, event, roleHids) => roleHids.has(String(event.source?.[1] ?? "")));
    }

    public static getInstance(): WorkflowTaskResolver {
        if (!WorkflowTaskResolver.instance) {
            WorkflowTaskResolver.instance = new WorkflowTaskResolver();
        }
        return WorkflowTaskResolver.instance;
    }

    private _isAssignee(user: User, task: IWorkflowTaskRecord): boolean {
        return user.roles.map((role) => String(role)).includes(String(task.assigneeRole));
    }

    /** The wire view of a task (see {@link IWorkflowTaskInboxRecord}). */
    private _toInbox(task: IWorkflowTaskRecord): IWorkflowTaskInboxRecord {
        const view: Partial<IWorkflowTaskRecord> = { ...task };
        delete view.parkedFiles;
        delete view.revision;
        return {
            ...(view as Omit<IWorkflowTaskRecord, "parkedFiles" | "revision">),
            ...(workflowTaskFileIntake(task.fileIntake) ? { files: WorkflowTaskService.getInstance().filesOf(task) } : {}),
        };
    }

    /** A task of the caller (assignee), else a 404 that does not tell foreign from unknown. */
    private async _ownTask(user: User, id: string): Promise<IWorkflowTaskRecord> {
        const task = await WorkflowTaskService.getInstance().getById(id);
        if (!task || !this._isAssignee(user, task)) {
            throw new NotFoundError({ message: `Workflow task ${id} not found` });
        }
        return task;
    }

    /** The job when it waits for exactly this task (suspended on `userTask` with its hid). */
    private async _jobWaitingFor(task: IWorkflowTaskRecord): Promise<IWorkflowJobRecord | undefined> {
        const job = await JobStore.getInstance().getById(task.jobId);
        const waiting = job?.status === "suspended"
            && job.waitState?.reason === "userTask"
            && String(job.waitState.payload?.taskHid ?? "") === String(task._hid)
            && Boolean(job.waitState.token);
        return waiting ? job : undefined;
    }

    /** The tenant the job runs in (the tenant of its trigger, as the content nodes use it), if any. */
    private _runTenant(job: IWorkflowJobRecord | undefined): string | undefined {
        const tenant = job?.context.trigger.tenant;
        return typeof tenant === "string" && tenant.length > 0 ? tenant : undefined;
    }

    /** The caller's task inbox (any of their roles). Defaults to open tasks. */
    public async getMyTasks(args: { user: User; status?: WorkflowTaskStatus }): Promise<IListResponse<IWorkflowTaskInboxRecord>> {
        const roleHids = args.user.roles.map((role) => String(role));
        if (roleHids.length === 0) { return { data: [], length: 0 }; }
        const tasks = await WorkflowTaskService.getInstance().listForRoles(roleHids, args.status ?? "open");
        const data = tasks.map((task) => this._toInbox(task));
        return { data, length: data.length };
    }

    /** A single task — assignees only. Unknown and foreign tasks both yield
     *  undefined (the route answers 404 without leaking existence). */
    public async getTaskById(args: { user: User; id: string }): Promise<IWorkflowTaskInboxRecord | undefined> {
        const task = await WorkflowTaskService.getInstance().getById(args.id);
        if (!task || !this._isAssignee(args.user, task)) { return undefined; }
        return this._toInbox(task);
    }

    /**
     * Submit a task: validate the values by the task's kind (form schema, or
     * none for a display task or a task that only takes files), SEAL the task
     * (status done, written optimistically on the revision read — a file
     * uploaded in between makes the seal re-check the record), then wake the
     * suspended job with the values and the sealed task's files (the stored
     * correlation token authenticates the resume). After the seal no upload
     * lands anymore, so the job gets exactly the files the task lists. When
     * the job turns out to be no longer waiting the seal is undone (the task
     * reopens, or is cancelled when the job has ended) — completing it
     * without delivering the values would silently lose them. Time values get
     * the zone of the tenant the job runs in, else of `tenant` (the request's
     * tenant), else of the default tenant.
     */
    public async submitTask(args: { user: User; id: string; values: Record<string, unknown>; button?: string; tenant?: string }): Promise<{ resumed: boolean }> {
        const service = WorkflowTaskService.getInstance();
        const task = await service.getById(args.id);
        if (!task) { throw new Error(`Workflow task ${args.id} not found`); }
        if (!this._isAssignee(args.user, task)) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Not an assignee of this workflow task", type: "allow", schema: "WorkflowTask", actions: ["update"],
            }));
        }
        if (task.status !== "open") {
            throw new Error(`Workflow task ${args.id} is not open (status: ${task.status})`);
        }

        // Correlate task -> job wait: the token lives only in the job's
        // waitState. The assignee check above is the authorization; the
        // waitState token stays the gate for EXTERNAL resume callers.
        const job = await this._jobWaitingFor(task);
        // The values belong to the run, so time values get the zone of the run's tenant. The
        // tenant of the request only counts for a run without a tenant (a cron or plain manual run).
        const tenant = this._runTenant(job) ?? args.tenant;

        // Validate BEFORE sealing and resuming — a readable error without
        // touching the task. Dismiss buttons complete WITHOUT form values (no
        // validation); unknown keys fall back to the standard submit button.
        const button = service.buttonDefinition(task, args.button);
        if (button.submit !== false) {
            await service.validateTaskSubmission(task, args.values, tenant);
            service.assertFilesComplete(task);
        }

        if (!job?.waitState?.token) {
            throw new Error(`Workflow job ${task.jobId} is no longer waiting — the task cannot be submitted`);
        }

        const submittedBy = args.user._hid.toString();
        const sealed = await service.submit(args.id, args.values, submittedBy, button.key, tenant);
        const resumed = await JobStore.getInstance().resume(task.jobId, {
            token: job.waitState.token,
            payload: {
                values: sealed.values ?? {},
                taskHid: String(task._hid),
                submittedBy,
                button: button.key,
                ...(workflowTaskFileIntake(sealed.fileIntake) ? { files: service.fileReferencesOf(sealed) } : {}),
            },
        });
        if (!resumed) {
            await service.reopenAfterFailedResume(sealed);
            throw new Error(`Workflow job ${task.jobId} is no longer waiting — the task cannot be submitted`);
        }

        RunnerHost.getInstance().poke();
        // Mirror the suspended → pending transition into the live document
        // right away — the engine only publishes again once a runner claims
        // the job. Guarded: without an observer even the re-read is wasted.
        if (JobDocumentService.getInstance().isObserved(task.jobId)) {
            const updated = await JobStore.getInstance().getById(task.jobId);
            if (updated) { JobDocumentService.getInstance().publish(updated); }
        }
        return { resumed: true };
    }

    /**
     * Cancel an open task of a cancellable workflow (assignees only), e.g. after starting a
     * workflow by mistake. It cancels the whole job like an admin's job cancel: the job's open
     * tasks leave the inboxes and nothing is undone. A task whose job already ended is only closed.
     */
    public async cancelTask(args: { user: User; id: string }): Promise<{ cancelled: true }> {
        const service = WorkflowTaskService.getInstance();
        const task = await this._ownTask(args.user, args.id);
        if (task.status !== "open") {
            throw new DataError({ message: `The task is no longer open (status: ${task.status})`, readableOnUi: true, variant: "warning" });
        }
        if (task.cancellable !== true) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "cancelling this workflow task (its workflow does not allow it)", type: "allow", schema: "WorkflowTask", actions: ["update"],
            }));
        }
        if (!(await cancelJobRun(task.jobId))) {
            // The job ended without closing this task: close it, so it leaves the inbox.
            await service.cancelForJob(task.jobId);
        }
        return { cancelled: true };
    }

    /**
     * Upload a file to an open task that takes files (assignees only). Content type, count and
     * the waiting job are checked before any byte is read; size and count are checked again on
     * the record the file is written to. Returns the file as the task lists it.
     */
    public async uploadTaskFile(args: { user: User; taskId: string; data: Readable; filename: string; contentType?: string }): Promise<IWorkflowTaskFileWire> {
        const service = WorkflowTaskService.getInstance();
        const task = await this._ownTask(args.user, args.taskId);
        if (task.status !== "open") {
            throw new DataError({ message: `The task is no longer open (status: ${task.status})`, readableOnUi: true, variant: "warning" });
        }
        const intake = workflowTaskFileIntake(task.fileIntake);
        if (!intake) { throw new DataError({ message: "This task takes no files", readableOnUi: true, variant: "warning" }); }
        if (!workflowTaskFileIntakeAccepts(intake, args.contentType)) {
            throw new DataError({
                message: `"${args.filename}" (${args.contentType ?? "unknown type"}) is not accepted — allowed: ${intake.contentTypes.join(", ")}`,
                readableOnUi: true,
                variant: "warning",
            });
        }
        if (service.filesOf(task).length >= intake.maxFiles) {
            throw new DataError({ message: `This task takes at most ${intake.maxFiles} file${intake.maxFiles === 1 ? "" : "s"}`, readableOnUi: true, variant: "warning" });
        }
        if (!(await this._jobWaitingFor(task))) {
            throw new DataError({ message: "The workflow no longer waits for this task", readableOnUi: true, variant: "warning" });
        }
        const { task: updated, fileId } = await service.addFile(args.taskId, {
            data: args.data,
            filename: args.filename,
            contentType: args.contentType,
            uploadedBy: args.user._hid.toString(),
        });
        const file = service.filesOf(updated).find((entry) => entry.file === fileId);
        if (!file) { throw new Error(`Workflow task ${args.taskId}: the uploaded file is missing after its write`); }
        return file;
    }

    /** Remove a file from an open task (assignees only); 404 for a file the task does not list. */
    public async removeTaskFile(args: { user: User; taskId: string; fileId: string }): Promise<{ removed: true }> {
        await this._ownTask(args.user, args.taskId);
        const removed = await WorkflowTaskService.getInstance().removeFile(args.taskId, args.fileId);
        if (!removed) { throw new NotFoundError({ message: `File ${args.fileId} of workflow task ${args.taskId} not found` }); }
        return { removed: true };
    }

    /** The bytes of a file parked at a task (assignees only, any status while the file is
     *  parked); 404 once it was removed or released. */
    public async getTaskFile(args: { user: User; taskId: string; fileId: string }): Promise<IWorkflowTaskFileStream> {
        const service = WorkflowTaskService.getInstance();
        const task = await this._ownTask(args.user, args.taskId);
        const entry = service.parkedFile(task, args.fileId);
        const notFound = () => new NotFoundError({ message: `File ${args.fileId} of workflow task ${args.taskId} not found` });
        if (!entry) { throw notFound(); }
        try {
            const stream = await BlobService.getInstance().getStream(entry.key);
            return { stream, filename: entry.filename, contentType: entry.contentType, size: entry.size };
        } catch (error) {
            if (error instanceof BlobNotFoundError) { throw notFound(); }
            throw error;
        }
    }
}

export default WorkflowTaskResolver;
