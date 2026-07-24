import type { IListResponse } from "../system/utils/query/IQuery.js";
import type { IWorkflowTaskRecord, WorkflowTaskStatus } from "../system/workflows/tasks/WorkflowTaskService.js";
import WorkflowTaskService from "../system/workflows/tasks/WorkflowTaskService.js";
import JobStore from "../system/workflows/engine/JobStore.js";
import JobDocumentService from "../system/workflows/engine/JobDocumentService.js";
import RunnerHost from "../system/workflows/engine/RunnerHost.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import User from "../system/user/User.js";

/** Inbox view of a task. The correlation token lives only in the job's
 *  waitState and is never part of the task record. */
export type IWorkflowTaskInboxRecord = IWorkflowTaskRecord;

/**
 * Permission layer for workflow user tasks. WorkflowTaskService is
 * permission-less; this resolver scopes every read/act to the caller's own
 * roles — a task is assigned to a role, so a user may only see/submit tasks
 * whose `assigneeRole` is one of their roles.
 *
 * Deliberately NO global permissions: the inbox is self-scoped by design
 * (like the notification bell, every user has one), so no admin-grantable
 * `WorkflowTask` permission is registered — role ownership IS the gate.
 */
class WorkflowTaskResolver {
    private static instance: WorkflowTaskResolver;

    private constructor() {}

    public static getInstance(): WorkflowTaskResolver {
        if (!WorkflowTaskResolver.instance) {
            WorkflowTaskResolver.instance = new WorkflowTaskResolver();
        }
        return WorkflowTaskResolver.instance;
    }

    private _isAssignee(user: User, task: IWorkflowTaskRecord): boolean {
        return user.roles.map((role) => String(role)).includes(String(task.assigneeRole));
    }

    /** The caller's task inbox (any of their roles). Defaults to open tasks. */
    public async getMyTasks(args: { user: User; status?: WorkflowTaskStatus }): Promise<IListResponse<IWorkflowTaskInboxRecord>> {
        const roleHids = args.user.roles.map((role) => String(role));
        if (roleHids.length === 0) return { data: [], length: 0 };
        const data = await WorkflowTaskService.getInstance().listForRoles(roleHids, args.status ?? "open");
        return { data, length: data.length };
    }

    /** A single task — assignees only. Unknown and foreign tasks both yield
     *  undefined (the route answers 404 without leaking existence). */
    public async getTaskById(args: { user: User; id: string }): Promise<IWorkflowTaskInboxRecord | undefined> {
        const task = await WorkflowTaskService.getInstance().getById(args.id);
        if (!task || !this._isAssignee(args.user, task)) return undefined;
        return task;
    }

    /**
     * Submit a task: validate the values against the task's form schema, wake
     * the suspended job (the stored correlation token authenticates the
     * resume), THEN mark the task done. Order matters: if the job is no
     * longer waiting the resume returns false and the task stays open —
     * completing it without delivering the values would silently lose them.
     */
    public async submitTask(args: { user: User; id: string; values: Record<string, unknown> }): Promise<{ resumed: boolean }> {
        const task = await WorkflowTaskService.getInstance().getById(args.id);
        if (!task) throw new Error(`Workflow task ${args.id} not found`);
        if (!this._isAssignee(args.user, task)) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Not an assignee of this workflow task", type: "allow", schema: "WorkflowTask", actions: ["update"],
            }));
        }
        if (task.status !== "open") {
            throw new Error(`Workflow task ${args.id} is not open (status: ${task.status})`);
        }

        // Validate BEFORE resuming — waking the job and then failing the
        // submission would leave a woken job without a completed task.
        const validated = WorkflowTaskService.getInstance().validateSubmission(task.formSchema, args.values);

        // Correlate task -> job wait: the token lives only in the job's
        // waitState. The assignee check above is the authorization; the
        // waitState token stays the gate for EXTERNAL resume callers.
        const job = await JobStore.getInstance().getById(task.jobId);
        const waitingForThisTask = job?.status === "suspended"
            && job.waitState?.reason === "userTask"
            && String(job.waitState.payload?.taskHid ?? "") === String(task._hid);
        if (!waitingForThisTask || !job?.waitState?.token) {
            throw new Error(`Workflow job ${task.jobId} is no longer waiting — the task cannot be submitted`);
        }

        const resumed = await JobStore.getInstance().resume(task.jobId, {
            token: job.waitState.token,
            payload: { values: validated, taskHid: String(task._hid), submittedBy: args.user._hid.toString() },
        });
        if (!resumed) {
            throw new Error(`Workflow job ${task.jobId} is no longer waiting — the task cannot be submitted`);
        }

        await WorkflowTaskService.getInstance().submit(args.id, validated, args.user._hid.toString());
        RunnerHost.getInstance().poke();
        // Mirror the suspended → pending transition into the live document
        // right away — the engine only publishes again once a runner claims
        // the job. Guarded: without an observer even the re-read is wasted.
        if (JobDocumentService.getInstance().isObserved(task.jobId)) {
            const updated = await JobStore.getInstance().getById(task.jobId);
            if (updated) JobDocumentService.getInstance().publish(updated);
        }
        return { resumed: true };
    }

    /**
     * Abort the waiting workflow from the task dialog. Only offered when the
     * Ask-user-input node opted in (`allowCancel`); assignee-ship is the
     * authorization — no workflow config permission involved. The job ends
     * `cancelled` and the cascade closes every open task of the job (they
     * leave all inboxes via the task events).
     */
    public async abortTask(args: { user: User; id: string }): Promise<{ cancelled: boolean }> {
        const task = await WorkflowTaskService.getInstance().getById(args.id);
        if (!task) throw new Error(`Workflow task ${args.id} not found`);
        if (!this._isAssignee(args.user, task)) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Not an assignee of this workflow task", type: "allow", schema: "WorkflowTask", actions: ["update"],
            }));
        }
        if (task.status !== "open") {
            throw new Error(`Workflow task ${args.id} is not open (status: ${task.status})`);
        }
        if (task.allowCancel !== true) {
            throw new Error(`Workflow task ${args.id} does not allow aborting the workflow`);
        }

        const cancelled = await JobStore.getInstance().requestCancel(task.jobId);
        // Cascade regardless: even when the job already ended otherwise, the
        // open task must not linger in the inboxes.
        await WorkflowTaskService.getInstance().cancelForJob(task.jobId);
        if (JobDocumentService.getInstance().isObserved(task.jobId)) {
            const updated = await JobStore.getInstance().getById(task.jobId);
            if (updated) JobDocumentService.getInstance().publish(updated);
        }
        return { cancelled };
    }
}

export default WorkflowTaskResolver;
