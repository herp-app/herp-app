import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowUserForm } from "herp-types";
import type { ISchema } from "../../../schemas/ISchema.js";
import type { JobContext } from "../JobContext.js";
import { randomUUID } from "crypto";
import { WORKFLOW_TASK_SUBMIT_KEY, workflowTaskButtons } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
import WorkflowUserFormSchema from "../../tasks/WorkflowUserFormSchema.js";
import { resolveRecipientRole } from "./recipientRole.js";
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
 * Reference-field option filters live as JSON STRINGS on the field
 * definition (`reference.filter`). A `{{…}}` inside that string is a MIXED
 * template to the resolver — an array value would concatenate into broken
 * JSON (`$in: "a,b"`). So these strings materialize structurally: parse,
 * resolve the parsed tree (raw types preserved — a hid list stays an
 * array), re-stringify — BEFORE the generic blob resolution walks the
 * remaining strings. Unreadable filter JSON stays untouched (the widget
 * surfaces its own error).
 */
function resolveReferenceFilters(value: unknown, context: JobContext): unknown {
    if (Array.isArray(value)) return value.map((entry) => resolveReferenceFilters(entry, context));
    if (!value || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        out[key] = resolveReferenceFilters(entry, context);
    }
    const reference = out.reference as { filter?: unknown } | undefined;
    if (reference && typeof reference === "object" && typeof reference.filter === "string" && reference.filter.includes("{{")) {
        try {
            const parsed = JSON.parse(reference.filter) as unknown;
            out.reference = { ...reference, filter: JSON.stringify(context.resolveValue(parsed)) };
        } catch {
            /* unreadable filter JSON — leave as-is */
        }
    }
    return out;
}

/** The non-nil entries of a prefill object — undefined when nothing (or no
 *  object) remains. */
function pruneNilEntries(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const entries = Object.entries(raw as Record<string, unknown>)
        .filter(([, value]) => value !== undefined && value !== null);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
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
        // The designer derives extra branch handles from the custom keys.
        buttons: field("buttons", "multiple", "Buttons", {
            optional: true,
            description: "Ordered dialog buttons. The standard submit button (key \"submit\") fires the default "
                + "branch; every other button gets its own branch. submit:false completes the task without form values",
            items: field("button", "document", "Button", {
                fields: {
                    key: field("key", "string", "Key"),
                    label: field("label", "string", "Label", { optional: true }),
                    submit: field("submit", "boolean", "Submits values", { optional: true }),
                    color: field("color", "string", "Color", { optional: true }),
                    icon: field("icon", "string", "Icon", { optional: true }),
                },
            }),
        }),
    };

    public override readonly inputSchema = {
        title: field("title", "string", "Title", { description: "Inbox headline; expressions allowed" }),
        description: field("description", "string", "Description", { optional: true }),
        assigneeRole: field("assigneeRole", "reference", "Assignee role", { reference: { type: "Content__system__roles" } }),
        due: field("due", "date", "Due", { optional: true }),
        initialValues: field("initialValues", "unknown", "Initial values", {
            optional: true,
            description: "Prefill of the fill-in form; values may contain {{...}} expressions against the job context",
        }),
    };

    public override readonly outputSchema = {
        values: field("values", "unknown", "Submitted values"),
        taskHid: field("taskHid", "string", "Task hid"),
        submittedBy: field("submittedBy", "reference", "Submitted by", {
            reference: { type: "Content__system__users" },
            description: "Hid of the user who submitted the form",
        }),
        button: field("button", "string", "Pressed button", {
            description: "Key of the button that completed the task",
        }),
    };

    public async execute({ config, inputs, node, jobId, user, context, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        if (resuming) {
            // The submission woke the job: publish what the assignee entered.
            // The pressed button picks the branch — the standard submit key
            // fires "default", every custom button fires its own branch.
            const button = String(resumePayload?.button ?? WORKFLOW_TASK_SUBMIT_KEY);
            return {
                outputs: {
                    values: resumePayload?.values ?? {},
                    taskHid: String(resumePayload?.taskHid ?? ""),
                    submittedBy: String(resumePayload?.submittedBy ?? ""),
                    button,
                },
                ...(button !== WORKFLOW_TASK_SUBMIT_KEY ? { branch: button } : {}),
            };
        }

        // `formSchema` is either a legacy plain field-definition map or the
        // inline designer's `IWorkflowUserForm` blob. The blob travels WHOLE
        // onto the task record — the inbox needs form/layout/widgets to
        // render. `{{…}}` expressions INSIDE the blob (field filters like
        // `{_hid: {$in: "{{context(nodes:search1/hids)}}"}}`, labels, enum
        // items) resolve against the JOB CONTEXT here: the task stores the
        // MATERIALIZED schema, so rendering and submit validation see the
        // same per-run form.
        const formSchema = context.resolveValue(resolveReferenceFilters(config.formSchema, context));
        // Fail fast on unreadable/empty/broken forms (missing field
        // references throw here) — better at suspend time than at submit.
        WorkflowUserFormSchema.fromConfig(formSchema);

        // Idempotent: a lost claim re-runs this node — reuse the task the
        // first run already created instead of duplicating it.
        const existing = await WorkflowTaskService.getInstance().findOpenForNode(jobId, node.id);
        // Prefill semantics: an entry whose expression resolved to nothing
        // (e.g. a pill with empty fallback on an absent context path) means
        // "no prefill for this field", never an error — the assignee fills
        // it in; submit validation still enforces required fields.
        const initialValues = pruneNilEntries(inputs.initialValues);
        const task = existing ?? await WorkflowTaskService.getInstance().create({
            title: requiredString(inputs, "title"),
            description: optionalString(inputs, "description"),
            formSchema: formSchema as ISchema | IWorkflowUserForm,
            assigneeRole: await resolveRecipientRole(requiredString(inputs, "assigneeRole"), "Ask user input node"),
            jobId,
            nodeId: node.id,
            due: optionalDate(inputs, "due"),
            // The EFFECTIVE ordered list (invalid entries dropped, standard
            // submit ensured) — dialog and submit validation share it.
            buttons: workflowTaskButtons(config.buttons),
            initialValues,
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
