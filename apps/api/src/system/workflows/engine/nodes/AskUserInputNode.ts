import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowUserForm } from "herp-types";
import type { ISchema } from "../../../schemas/ISchema.js";
import { randomUUID } from "crypto";
import { WorkflowNodeType } from "../NodeType.js";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
import WorkflowUserFormSchema from "../../tasks/WorkflowUserFormSchema.js";
import { field } from "./nodeFields.js";

/** Required string input: rejects absent values and non-primitives (a
 *  mis-typed expression must fail loudly, not leak "[object Object]"). */
function requiredString(inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number") return String(value);
    throw new Error(`Ask user input node requires a string \`${key}\` input`);
}

function optionalString(inputs: Record<string, unknown>, key: string): string | undefined {
    const value = inputs[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value === "string" || typeof value === "number") return String(value);
    throw new Error(`Ask user input node input \`${key}\` must be a string`);
}

function optionalDate(inputs: Record<string, unknown>, key: string): Date | undefined {
    const value = inputs[key];
    if (value === undefined || value === null || value === "") return undefined;
    if (value instanceof Date) return value;
    if (typeof value === "string" || typeof value === "number") {
        const date = new Date(value);
        if (!Number.isNaN(date.getTime())) return date;
    }
    throw new Error(`Ask user input node input \`${key}\` must be a date`);
}

/**
 * Creates a user task and parks the job (suspend-not-block) until an
 * assignee submits the fill-in form. The task carries the node's configured
 * `formSchema`; WorkflowTaskResolver validates the submission against it and
 * wakes the job via the task's correlation token. On the resumed run the
 * node publishes the submitted values to `nodes.<id>`.
 */
export class AskUserInputNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/data/askUser",
        group: "data",
        label: "Ask user input",
        description: "Create a user task and wait for its form submission",
        icon: "assignment_ind",
    };

    public override readonly summary = ["{inputs.title}"];

    public override readonly configurationSchema = {
        formSchema: field("formSchema", "schema", "Form schema", {
            description: "Field definitions of the form the assignee fills in",
        }),
        mode: field("mode", "enumeration", "Delivery", {
            optional: true,
            items: { inbox: "Task inbox + notification", direct: "Open directly" },
            description: "inbox (default): task appears in the assignees' inbox and the role is notified. "
                + "direct: the form opens immediately for online assignees (no notification; the task still lists in the inbox)",
        }),
    };

    public override readonly inputSchema = {
        title: field("title", "string", "Title", { description: "Inbox headline; expressions allowed" }),
        description: field("description", "string", "Description", { optional: true }),
        assigneeRole: field("assigneeRole", "reference", "Assignee role", { reference: { type: "Content__system__roles" } }),
        due: field("due", "date", "Due", { optional: true }),
    };

    public override readonly outputSchema = {
        values: field("values", "unknown", "Submitted values"),
        taskHid: field("taskHid", "string", "Task hid"),
    };

    public async execute({ config, inputs, node, jobId, user, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming) {
            // The submission woke the job: publish what the assignee entered.
            return {
                outputs: {
                    values: resumePayload?.values ?? {},
                    taskHid: String(resumePayload?.taskHid ?? ""),
                },
            };
        }

        // `formSchema` is either a legacy plain field-definition map or the
        // inline designer's `IWorkflowUserForm` blob. The blob travels WHOLE
        // onto the task record — the inbox needs form/layout/widgets to
        // render.
        const formSchema = config.formSchema;
        // Fail fast on unreadable/empty/broken forms (missing field
        // references throw here) — better at suspend time than at submit.
        WorkflowUserFormSchema.fromConfig(formSchema);

        // Idempotent: a lost claim re-runs this node — reuse the task the
        // first run already created instead of duplicating it.
        const existing = await WorkflowTaskService.getInstance().findOpenForNode(jobId, node.id);
        const task = existing ?? await WorkflowTaskService.getInstance().create({
            title: requiredString(inputs, "title"),
            description: optionalString(inputs, "description"),
            formSchema: formSchema as ISchema | IWorkflowUserForm,
            assigneeRole: requiredString(inputs, "assigneeRole"),
            jobId,
            nodeId: node.id,
            due: optionalDate(inputs, "due"),
            author: user._hid.toString(),
        });
        log("info", `User task ${String(task._hid)} ${existing ? "reused" : "created"} for role ${String(task.assigneeRole)}`);

        // Delivery — only for a freshly created task (an idempotent re-run
        // must not notify or pop the dialog twice). "direct" pushes an open
        // signal to online assignees instead of notifying the role; the task
        // is in the inbox list either way.
        if (!existing) {
            if (config.mode === "direct") {
                WorkflowTaskService.getInstance().announceDirectOpen(task);
            } else {
                // The task itself is the primary artifact — a failed
                // notification (e.g. missing permission of the run-as user)
                // must not fail the node.
                try {
                    await NotificationResolver.getInstance().createNotification({
                        user,
                        input: {
                            recipientRole: String(task.assigneeRole),
                            title: task.title,
                            message: task.description ?? task.title,
                            icon: "assignment_ind",
                            type: "workflowTask",
                        },
                    });
                } catch (error) {
                    log("warning", `Task notification failed: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        }

        // The correlation token lives ONLY in the wait state (with the task
        // hid for the submit-side correlation check) — never on the task.
        return {
            suspend: {
                reason: "userTask",
                token: randomUUID(),
                payload: { taskHid: String(task._hid) },
            },
        };
    }
}
