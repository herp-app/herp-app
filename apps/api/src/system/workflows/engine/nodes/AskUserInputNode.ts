import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowUserForm } from "herp-types";
import type { ISchema } from "../../../schemas/ISchema.js";
import type { JobContext } from "../JobContext.js";
import { workflowTaskButtons, workflowTaskDialogSize, WORKFLOW_NODE_TYPES } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import WorkflowUserFormSchema from "../../tasks/WorkflowUserFormSchema.js";
import { field } from "./nodeFields.js";
import { optionalDate, optionalString, requiredString } from "./nodeInputs.js";
import { createOrReuseTask, deliverTask, deliveryModeField, resolveAssignee, suspendForTask, taskDelivery, taskResumeOutcome, USER_TASK_INITIAL_CONFIG } from "./userTaskNode.js";

/**
 * @file Node type `workflow/data/askUser`: creates a form task for a role or user (empty = the
 * triggering user), delivers it by the node's "Open automatically" mode and parks the job until
 * an assignee submits; the submission is published to `nodes.<id>`. Always suspends, so it is
 * refused inside loop containers at save.
 */

const NODE_LABEL = "Ask user input node";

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
    if (Array.isArray(value)) { return value.map((entry) => resolveReferenceFilters(entry, context)); }
    if (!value || typeof value !== "object") { return value; }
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
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { return undefined; }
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
        id: WORKFLOW_NODE_TYPES.askUser,
        group: "data",
        label: "Ask user input",
        description: "Create a user task and wait for its form submission",
        icon: "assignment_ind",
    };

    public override readonly summary = ["{inputs.title}"];

    /** Completes only when an assignee submits — never inside a loop body. */
    public override readonly alwaysSuspends = true;

    public override readonly initialConfig = { ...USER_TASK_INITIAL_CONFIG };

    public override readonly configurationSchema = {
        formSchema: field("formSchema", "schema", "Form schema", {
            description: "Field definitions of the form the assignee fills in",
        }),
        mode: deliveryModeField(),
        dialogSize: field("dialogSize", "enumeration", "Dialog size", {
            optional: true,
            items: { small: "Small (default)", medium: "Medium", large: "Large", full: "Full width" },
            description: "How wide the fill-in dialog opens. Every size still fits a smaller screen; "
                + "\"Full width\" suits wide content like a document preview",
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
        assigneeRole: field("assigneeRole", "reference", "Assignee (role or user; empty = triggering user)", {
            optional: true,
            reference: { type: "Content__system__roles" },
            description: "Role whose holders get the task, or a user hid (resolves to the user's personal role). "
                + "Empty: the user who triggered the run",
        }),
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

    public async execute({ workflow, config, inputs, node, jobId, user, context, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        // The submission woke the job: publish what the assignee entered;
        // the pressed button picks the branch.
        if (resuming) { return taskResumeOutcome(resumePayload); }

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

        // An absent mode keeps the behaviour of nodes saved before the
        // choice existed (see taskDelivery): the phone opens such a task in a
        // run it fired itself, as it always did.
        const { openOn, stored } = taskDelivery(config.mode);
        const { task, created } = await createOrReuseTask({
            jobId,
            nodeId: node.id,
            build: async () => ({
                title: requiredString(NODE_LABEL, inputs, "title"),
                description: optionalString(NODE_LABEL, inputs, "description"),
                kind: "form",
                ...(stored ? { openOn: stored } : {}),
                formSchema: formSchema as ISchema | IWorkflowUserForm,
                assigneeRole: await resolveAssignee({ raw: inputs, key: "assigneeRole", context, nodeLabel: NODE_LABEL }),
                due: optionalDate(NODE_LABEL, inputs, "due"),
                // The EFFECTIVE ordered list (invalid entries dropped, standard
                // submit ensured) — dialog and submit validation share it.
                buttons: workflowTaskButtons(config.buttons),
                cancellable: workflow.cancellable,
                dialogSize: workflowTaskDialogSize(config.dialogSize),
                // Prefill semantics: an entry whose expression resolved to
                // nothing (e.g. a pill with empty fallback on an absent context
                // path) means "no prefill for this field", never an error — the
                // assignee fills it in; submit validation still enforces
                // required fields.
                initialValues: pruneNilEntries(inputs.initialValues),
                author: user._hid.toString(),
            }),
        });
        log("info", `User task ${String(task._hid)} ${created ? "created" : "reused"} for role ${String(task.assigneeRole)}`);

        // Delivery only for a freshly created task: an idempotent re-run
        // must not notify or pop the dialog twice.
        if (created) { await deliverTask({ task, openOn, user, log }); }
        return suspendForTask(task);
    }
}
