import ContentService from "../../content/ContentService.js";
import FilterService from "../../filters/FilterService.js";
import Schema from "../../schemas/Schema.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import { getFieldInstance } from "../../fields/fields/index.js";
import type { ISchema } from "../../schemas/ISchema.js";
import type { IValues } from "../../fields/BaseCollection.js";
import type { IFilter } from "../../filters/Filter.js";
import type { Hid } from "herp-types";

const WORKFLOW_TASK_BUNDLE = "system";
const WORKFLOW_TASK_ENTITY = "workflowTasks";

export type WorkflowTaskStatus = "open" | "done" | "cancelled";

export interface IWorkflowTaskInput {
    title: string;
    description?: string;
    /** Field definitions of the fill-in form (same shape as entity fields). */
    formSchema: ISchema;
    /** Role hid whose holders receive the task. */
    assigneeRole: string;
    jobId: string;
    nodeId: string;
    due?: Date;
    /** User hid recorded as createdBy/updatedBy (the job's execution identity). */
    author: string;
}

export interface IWorkflowTaskRecord extends IValues {
    _hid: Hid;
    title: string;
    description?: string;
    formSchema: ISchema;
    assigneeRole: Hid;
    status: WorkflowTaskStatus;
    jobId: string;
    nodeId: string;
    due?: Date;
    values?: Record<string, unknown>;
    submittedBy?: Hid;
    createdAt?: Date;
    updatedAt?: Date;
    deleted?: boolean;
}

/**
 * Ad-hoc schema over a task's stored `formSchema` field definitions: a
 * submission is validated exactly like content, without the form ever being
 * a registered entity (pattern: Schema + getFieldInstance).
 */
class WorkflowTaskFormSchema extends Schema {
    constructor(formSchema: ISchema) {
        // No hid: submissions are plain value objects, not content records.
        super("WorkflowTaskForm", { generateHid: false });
        for (const [name, definition] of Object.entries(formSchema)) {
            this.setField(name, getFieldInstance(definition));
        }
    }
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

    /** Create an open task. The correlation token lives ONLY in the job's
     *  waitState (never on the task record): task records are regular
     *  content and must not carry the resume gate. */
    public async create(input: IWorkflowTaskInput): Promise<IWorkflowTaskRecord> {
        const now = new Date();
        const values: IValues = {
            title: input.title,
            formSchema: input.formSchema,
            assigneeRole: input.assigneeRole,
            status: "open",
            jobId: input.jobId,
            nodeId: input.nodeId,
            ...(input.description ? { description: input.description } : {}),
            ...(input.due ? { due: input.due } : {}),
            createdBy: input.author,
            updatedBy: input.author,
            createdAt: now,
            updatedAt: now,
        };
        const created = await ContentService.getInstance().create(this._schema().build(values));
        return created.values as IWorkflowTaskRecord;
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
     * Validate a submission against the task's stored form schema. Throws a
     * ValidationError on failure; returns the validated values. Public so the
     * resolver can validate BEFORE resuming the job — a resume followed by a
     * failing validation would wake the job without completing the task.
     */
    public validateSubmission(formSchema: ISchema, values: Record<string, unknown>): Record<string, unknown> {
        const validated = new WorkflowTaskFormSchema(formSchema).build(values, undefined, { strict: true });
        return validated.values as Record<string, unknown>;
    }

    /** Complete an open task: validates `values` against the stored form
     *  schema, then persists status done + values + submittedBy. */
    public async submit(id: string, values: Record<string, unknown>, submittedByHid: string): Promise<IWorkflowTaskRecord> {
        const existing = await ContentService.getInstance().getByNameAndId({
            bundle: WORKFLOW_TASK_BUNDLE, entity: WORKFLOW_TASK_ENTITY, id,
        });
        const task = existing.values as IWorkflowTaskRecord;
        if (task.status !== "open") {
            throw new Error(`Workflow task ${id} is not open (status: ${task.status})`);
        }
        const validated = this.validateSubmission(task.formSchema, values);
        const merged: IValues = {
            ...existing.values,
            status: "done",
            values: validated,
            submittedBy: submittedByHid,
            updatedAt: new Date(),
        };
        const updated = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        return updated.values as IWorkflowTaskRecord;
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
            await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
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
