import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNode, IWorkflowTaskButton } from "herp-types";
import type { IWorkflowTaskScannerOptions, IWorkflowTaskScannerPresentation, WorkflowCodeFormat } from "herp-core";
import type { ISchema } from "../../../schemas/ISchema.js";
import type Workflow from "../../Workflow.js";
import {
    WORKFLOW_CODE_FORMATS,
    WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH,
    WORKFLOW_SCAN_PATTERN_MAX_LENGTH,
    WORKFLOW_TASK_SCANNER_RENDERER,
    isWorkflowCodeFormat,
    workflowScanPatternProblem,
} from "herp-core";
import {
    WORKFLOW_NODE_TYPES,
    WORKFLOW_TASK_SUBMIT_KEY,
    workflowTaskButtons,
} from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { optionalDate, optionalString, requiredString } from "./nodeInputs.js";
import {
    createOrReuseTask,
    deliverTask,
    deliveryModeField,
    resolveAssignee,
    suspendForTask,
    taskDelivery,
    taskResumeOutcome,
    USER_TASK_INITIAL_CONFIG,
} from "./userTaskNode.js";

/**
 * @file Node type `workflow/data/scanCode`: asks a role or user (empty = the triggering user) to
 * scan a barcode or QR code. It creates a normal FORM task (required string `code`, optional
 * string `format`) with a `scanner` presentation hint: a client that knows the renderer (the
 * phone) scans natively and submits the form; every other client shows the form, where a
 * keyboard-wedge scanner types the code. Formats and pattern are scanner hints only — content
 * checks belong in the workflow. On resume the node publishes the code, its format and who
 * submitted with which button; custom buttons complete without a code and fire their branch.
 * Always suspends, so it is refused inside loop containers at save.
 */

const NODE_LABEL = "Scan code node";

/** Form field the scanned code is written to. */
const CODE_FIELD = "code";
/** Form field the detected code format is written to. */
const FORMAT_FIELD = "format";

/** Designer labels of the code formats, in dropdown order. */
const FORMAT_ITEMS: Readonly<Record<WorkflowCodeFormat, string>> = {
    qr: "QR code",
    code128: "Code 128",
    code39: "Code 39",
    code93: "Code 93",
    ean13: "EAN-13",
    ean8: "EAN-8",
    upc_a: "UPC-A",
    upc_e: "UPC-E",
    itf14: "ITF-14",
    codabar: "Codabar",
    datamatrix: "Data Matrix",
    pdf417: "PDF417",
    aztec: "Aztec",
};

/** The task's form: a fresh field map per task (the stored record must not share objects). The
 *  hids are stable so the client's form keeps its widgets across reloads. */
function scanFormSchema(): ISchema {
    return {
        [CODE_FIELD]: field(CODE_FIELD, "string", "Code", {
            _hid: "Field__string.6ad5ff575afa51b6cf6dfae3",
            description: "The scanned or typed code",
        }),
        [FORMAT_FIELD]: field(FORMAT_FIELD, "string", "Format", {
            _hid: "Field__string.6ad5ff5780c57f47d1488e83",
            optional: true,
            description: "Format of the scanned code (e.g. qr, ean13); empty when typed",
        }),
    };
}

/**
 * The scanner hints of a node config: `formats` (known formats only, empty/absent = every
 * format) and `pattern` (usable per {@link workflowScanPatternProblem}; empty = none). Throws
 * a readable problem (without workflow context) for anything else.
 */
function scannerOptions(config: Record<string, unknown>): Pick<IWorkflowTaskScannerOptions, "formats" | "pattern"> {
    const rawFormats = config.formats ?? [];
    if (!Array.isArray(rawFormats)) { throw new Error("formats must be a list of code formats"); }
    const unknown = rawFormats.filter((format) => !isWorkflowCodeFormat(format));
    if (unknown.length > 0) {
        throw new Error(`unknown code format(s) ${unknown.map((format) => `"${String(format)}"`).join(", ")} — `
            + `allowed: ${WORKFLOW_CODE_FORMATS.join(", ")}`);
    }
    const formats = [...new Set(rawFormats as WorkflowCodeFormat[])];
    const rawPattern = config.pattern ?? "";
    if (typeof rawPattern !== "string") { throw new Error("pattern must be a text"); }
    if (rawPattern.length > 0) {
        const problem = workflowScanPatternProblem(rawPattern);
        if (problem) { throw new Error(`the scan pattern ${problem}`); }
    }
    return {
        ...(formats.length > 0 ? { formats } : {}),
        ...(rawPattern.length > 0 ? { pattern: rawPattern } : {}),
    };
}

/** The effective buttons: the standard submit button submits the code; every custom button
 *  completes the task without values (e.g. "No code") and fires its own branch. */
function scanButtons(raw: unknown): IWorkflowTaskButton[] {
    return workflowTaskButtons(raw).map((button) => ({ ...button, submit: button.key === WORKFLOW_TASK_SUBMIT_KEY }));
}

/**
 * Asks for one scanned code and waits for it. The task is a normal `form` task: the submission
 * validates against its two-field form like any Ask-user-input submission, so a missing code is
 * rejected by the form validation, not by the scanner hints.
 */
export class ScanCodeNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.scanCode,
        group: "data",
        label: "Scan code",
        description: "Ask a user to scan a barcode or QR code and wait for it",
        icon: "qr_code_scanner",
    };

    public override readonly summary = ["{inputs.title}"];

    /** Completes only when an assignee submits — never inside a loop body. */
    public override readonly alwaysSuspends = true;

    public override readonly initialConfig = { ...USER_TASK_INITIAL_CONFIG };

    public override readonly configurationSchema = {
        formats: field("formats", "multiple", "Code formats", {
            optional: true,
            description: "Formats the scanner looks for; empty = every format. A scanner hint only",
            items: field("format", "enumeration", "Format", { items: { ...FORMAT_ITEMS } }),
        }),
        pattern: field("pattern", "string", "Pattern", {
            optional: true,
            description: `Regular expression the whole code must match for the scanner to take it (max `
                + `${WORKFLOW_SCAN_PATTERN_MAX_LENGTH} characters), e.g. \\d{13}. A scanner hint to pick the right `
                + "code among several — check the content in the workflow (If/Switch). A heuristic check rejects "
                + "backreferences, lookarounds, repeated groups with a quantifier or alternation inside like (a+)+ "
                + `or (a|aa)*, and back-to-back quantifiers on the same atom like \\d+\\d+; a code longer than `
                + `${WORKFLOW_SCAN_PATTERN_MAX_CODE_LENGTH} characters never matches a pattern`,
        }),
        mode: deliveryModeField(),
        // The designer derives extra branch handles from the custom keys
        // (workflowTaskButtonBranches); the engine releases the pressed key.
        buttons: field("buttons", "multiple", "Buttons", {
            optional: true,
            description: "Ordered buttons. The standard button (key \"submit\") submits the code and fires the default "
                + "branch; every other button completes the task without a code and gets its own branch",
            items: field("button", "document", "Button", {
                fields: {
                    key: field("key", "string", "Key"),
                    label: field("label", "string", "Label", { optional: true }),
                    color: field("color", "string", "Color", { optional: true }),
                    icon: field("icon", "string", "Icon", { optional: true }),
                },
            }),
        }),
    };

    public override readonly inputSchema = {
        title: field("title", "string", "Title", { description: "Headline of the task; expressions allowed" }),
        description: field("description", "string", "Description", { optional: true }),
        assigneeRole: field("assigneeRole", "reference", "Assignee (role or user; empty = triggering user)", {
            optional: true,
            reference: { type: "Content__system__roles" },
            description: "Role whose holders get the task, or a user hid (resolves to the user's personal role). "
                + "Empty: the user who triggered the run",
        }),
        due: field("due", "date", "Due", { optional: true }),
    };

    public override readonly outputSchema = {
        code: field("code", "string", "Code", {
            optional: true,
            description: "The scanned or typed code (plain text); absent when a custom button completed the task",
        }),
        format: field("format", "string", "Format", {
            optional: true,
            description: "Format of the scanned code (e.g. qr, ean13); absent when typed",
        }),
        taskHid: field("taskHid", "string", "Task hid"),
        submittedBy: field("submittedBy", "reference", "Submitted by", {
            reference: { type: "Content__system__users" },
            description: "Hid of the user who completed the task",
        }),
        button: field("button", "string", "Pressed button", {
            description: "Key of the button that completed the task",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        try {
            scannerOptions((node.config ?? {}) as Record<string, unknown>);
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    public async execute({ workflow, config, inputs, node, jobId, user, context, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        // The submission woke the job: publish the code (absent for a custom
        // button, which submits no values) next to who pressed which button.
        if (resuming) {
            const outcome = taskResumeOutcome(resumePayload, { withValues: false });
            const values = (resumePayload?.values ?? {}) as Record<string, unknown>;
            const code = values[CODE_FIELD];
            const format = values[FORMAT_FIELD];
            return {
                ...outcome,
                outputs: {
                    ...(typeof code === "string" ? { code } : {}),
                    ...(typeof format === "string" && format.length > 0 ? { format } : {}),
                    ...outcome.outputs,
                },
            };
        }

        let hints: Pick<IWorkflowTaskScannerOptions, "formats" | "pattern">;
        try {
            hints = scannerOptions(config);
        } catch (error) {
            throw new Error(`${NODE_LABEL}: ${error instanceof Error ? error.message : String(error)}`);
        }
        const presentation: IWorkflowTaskScannerPresentation = {
            renderer: WORKFLOW_TASK_SCANNER_RENDERER,
            field: CODE_FIELD,
            options: { formatField: FORMAT_FIELD, ...hints },
        };

        const { openOn, stored } = taskDelivery(config.mode);
        const { task, created } = await createOrReuseTask({
            jobId,
            nodeId: node.id,
            build: async () => ({
                title: requiredString(NODE_LABEL, inputs, "title"),
                description: optionalString(NODE_LABEL, inputs, "description"),
                kind: "form",
                ...(stored ? { openOn: stored } : {}),
                formSchema: scanFormSchema(),
                presentation,
                assigneeRole: await resolveAssignee({ raw: inputs, key: "assigneeRole", context, nodeLabel: NODE_LABEL }),
                due: optionalDate(NODE_LABEL, inputs, "due"),
                buttons: scanButtons(config.buttons),
                cancellable: workflow.cancellable,
                dialogSize: "small",
                author: user._hid.toString(),
            }),
        });
        log("info", `Scan task ${String(task._hid)} ${created ? "created" : "reused"} for role ${String(task.assigneeRole)}`);

        // Delivery only for a freshly created task: an idempotent re-run
        // must not notify or pop the dialog twice.
        if (created) { await deliverTask({ task, openOn, user, log, icon: "qr_code_scanner" }); }
        return suspendForTask(task);
    }
}
