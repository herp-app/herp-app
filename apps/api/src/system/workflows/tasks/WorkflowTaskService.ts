import ContentService from "../../content/ContentService.js";
import EventLogService from "../../eventLogs/EventLogService.js";
import FilterService from "../../filters/FilterService.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import WorkflowUserFormSchema from "./WorkflowUserFormSchema.js";
import type { ISchema } from "../../schemas/ISchema.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IFilter } from "../../filters/Filter.js";
import type { Hid, IWorkflowTaskButton, IWorkflowTaskDisplayTarget, IWorkflowTaskPresentation, IWorkflowTaskWire as IWorkflowTaskBase, IWorkflowUserForm, WorkflowTaskDialogSize, WorkflowTaskKind, WorkflowTaskOpenOn, WorkflowTaskStatus } from "herp-types";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { WORKFLOW_TASK_SUBMIT_KEY, workflowTaskKind } from "herp-types";

/**
 * @file Persistence primitives of workflow user tasks (permission-less; WorkflowTaskResolver
 * gates): create with kind / openOn / presentation / display target, inbox listing, per-kind submission
 * validation, submit, cancel, and the task change events on the `/events` stream.
 */

const WORKFLOW_TASK_BUNDLE = "system";
const WORKFLOW_TASK_ENTITY = "workflowTasks";

export type { WorkflowTaskStatus } from "herp-types";

/** Api-side task record: the shared wire base (herp-types) with the keys
 *  the platform types differently — hids as `Hid`, dates as `Date`, the
 *  form as its real union (base/override pattern, see IPersona). */
export interface IWorkflowTaskRecord extends OverrideKeys<IWorkflowTaskBase, {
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
    /** User hid recorded as createdBy/updatedBy (the job's execution identity). */
    author: string;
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
            if (e instanceof NotFoundError) return undefined;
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
        if (roleHids.length === 0) return [];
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
     * the task.
     */
    public validateSubmission(formSchema: ISchema | IWorkflowUserForm, values: Record<string, unknown>): Record<string, unknown> {
        const validated = WorkflowUserFormSchema.fromConfig(formSchema).build(values, undefined, { strict: true });
        return validated.values as Record<string, unknown>;
    }

    /**
     * Validate a submission by the task's kind: a `form` task (and every task
     * stored before kinds existed) validates against its form schema through
     * {@link validateSubmission}; a `display` task takes no values and yields
     * `{}` whatever was sent.
     */
    public validateTaskSubmission(task: Pick<IWorkflowTaskRecord, "kind" | "formSchema">, values: Record<string, unknown>): Record<string, unknown> {
        if (workflowTaskKind(task.kind) === "display") return {};
        if (task.formSchema === undefined) {
            throw new Error("The workflow task has no form to validate the submission against");
        }
        return this.validateSubmission(task.formSchema, values);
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

    /** Complete an open task: validates `values` by the task's kind
     *  (submitting buttons only — a dismiss button completes without
     *  values), then persists status done + values + submittedBy + button. */
    public async submit(id: string, values: Record<string, unknown>, submittedByHid: string, buttonKey?: string): Promise<IWorkflowTaskRecord> {
        const existing = await ContentService.getInstance().getByNameAndId({
            bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id,
        });
        const task = existing.values as IWorkflowTaskRecord;
        if (task.status !== "open") {
            throw new Error(`Workflow task ${id} is not open (status: ${task.status})`);
        }
        const button = this.buttonDefinition(task, buttonKey);
        const validated = button.submit !== false ? this.validateTaskSubmission(task, values) : {};
        const merged: IValues = {
            ...existing.values,
            status: "done",
            values: validated,
            submittedBy: submittedByHid,
            button: button.key,
            updatedAt: new Date(),
        };
        const updated = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        const record = updated.values as IWorkflowTaskRecord;
        this._emitEvent("update", record);
        return record;
    }

    /** Cancel every still-open task of a job (job failed/cancelled — nothing
     *  will ever consume a submission again). Returns the number cancelled. */
    public async cancelForJob(jobId: string): Promise<number> {
        const tasks = await this.listForJob(jobId);
        let cancelled = 0;
        for (const task of tasks) {
            if (task.status !== "open") continue;
            const id = String(task._hid);
            const existing = await ContentService.getInstance().getByNameAndId({
                bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id,
            });
            const merged: IValues = { ...existing.values, status: "cancelled", updatedAt: new Date() };
            const updated = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
            this._emitEvent("update", updated.values as IWorkflowTaskRecord);
            cancelled++;
        }
        return cancelled;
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
