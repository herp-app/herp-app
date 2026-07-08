import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { randomUUID } from "crypto";
import type { ISchema } from "../../../schemas/ISchema.js";
import { WorkflowNodeType } from "../NodeType.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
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

    public override readonly configurationSchema = {
        formSchema: field("formSchema", "schema", "Form schema", {
            description: "Field definitions of the form the assignee fills in",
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

        const formSchema = config.formSchema;
        if (formSchema === null || typeof formSchema !== "object" || Array.isArray(formSchema)
            || Object.keys(formSchema).length === 0) {
            throw new Error("Ask user input node requires a non-empty `formSchema` object in its configuration");
        }

        // Idempotent: a lost claim re-runs this node — reuse the task the
        // first run already created instead of duplicating it.
        const existing = await WorkflowTaskService.getInstance().findOpenForNode(jobId, node.id);
        const task = existing ?? await WorkflowTaskService.getInstance().create({
            title: requiredString(inputs, "title"),
            description: optionalString(inputs, "description"),
            formSchema: formSchema as ISchema,
            assigneeRole: requiredString(inputs, "assigneeRole"),
            jobId,
            nodeId: node.id,
            due: optionalDate(inputs, "due"),
            author: user._hid.toString(),
        });
        log("info", `User task ${String(task._hid)} ${existing ? "reused" : "created"} for role ${String(task.assigneeRole)}`);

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
