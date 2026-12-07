import type { INodeExecuteArgs, INodeOutcome } from "../NodeType.js";
import type { IField } from "../../../fields/Field.js";
import type { ITaskFileReference, IWorkflowTaskButton, IWorkflowTaskFileIntake, IWorkflowTaskPresentation } from "herp-types";
import { WORKFLOW_TASK_FILE_MAX_BYTES, WORKFLOW_TASK_SUBMIT_KEY, workflowTaskButtons } from "herp-types";
import { isTaskFileReference } from "herp-types/utils";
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
} from "./userTaskNode.js";

/**
 * @file Shared parts of the node types whose user task takes files instead of form values
 * (Capture photo, Scan document): the size and count settings, the buttons (the standard one hands
 * the files over, custom ones complete without files), the input and output fields, creating the
 * form task without a form that carries the file intake and presentation hint, and the outputs on
 * resume (the files as task file references for the Add asset node).
 */

const BYTES_PER_MEGABYTE = 1024 * 1024;

/** Largest per-file size a node may configure, in MB (the platform ceiling). */
export const FILE_TASK_MAX_SIZE_MB = WORKFLOW_TASK_FILE_MAX_BYTES / BYTES_PER_MEGABYTE;

/** Default largest file, in MB. */
export const FILE_TASK_DEFAULT_SIZE_MB = 20;

/** A whole-number setting of a node config within a range; an absent value is the default.
 *  Throws a readable problem (without workflow context) otherwise. */
export function integerSetting(config: Record<string, unknown>, key: string, fallback: number, min: number, max: number): number {
    const raw = config[key] ?? fallback;
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
        throw new Error(`${key} must be a whole number from ${min} to ${max}`);
    }
    return raw;
}

/** The per-file size limit of a node config (`maxFileSizeMb`) in bytes. */
export function maxBytesSetting(config: Record<string, unknown>): number {
    return integerSetting(config, "maxFileSizeMb", FILE_TASK_DEFAULT_SIZE_MB, 1, FILE_TASK_MAX_SIZE_MB) * BYTES_PER_MEGABYTE;
}

/** The `maxFileSizeMb` config field. */
export function maxFileSizeField(label: string): IField {
    return field("maxFileSizeMb", "number", label, {
        optional: true,
        description: `1 to ${FILE_TASK_MAX_SIZE_MB} MB (default ${FILE_TASK_DEFAULT_SIZE_MB})`,
    });
}

/** The effective buttons: the standard submit button hands the files over; every custom button
 *  completes the task without them and fires its own branch. */
export function fileTaskButtons(raw: unknown): IWorkflowTaskButton[] {
    return workflowTaskButtons(raw).map((button) => ({ ...button, submit: button.key === WORKFLOW_TASK_SUBMIT_KEY }));
}

/** The shared config fields: delivery mode and buttons. `what` names the files in descriptions. */
export function fileTaskConfigFields(what: string): Record<string, IField> {
    return {
        mode: deliveryModeField(),
        // The designer derives extra branch handles from the custom keys
        // (workflowTaskButtonBranches); the engine releases the pressed key.
        buttons: field("buttons", "multiple", "Buttons", {
            optional: true,
            description: `Ordered buttons. The standard button (key "submit") hands over the ${what} and fires the default `
                + `branch; every other button completes the task without the ${what} and gets its own branch`,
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
}

/** The shared inputs: title, description, assignee (empty = the triggering user) and due date. */
export function fileTaskInputFields(): Record<string, IField> {
    return {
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
}

/** The shared outputs: the files as task file references, the first one, their count and who
 *  completed the task with which button. Labels name what the files are. */
export function fileTaskOutputFields(labels: { files: string; file: string; item: string; count: string }): Record<string, IField> {
    return {
        files: field("files", "multiple", labels.files, {
            optional: true,
            description: "File references, oldest first — bind them to the Add asset node's file input. "
                + "Empty when a custom button completed the task; released once the workflow has ended",
            items: field("taskFile", "unknown", labels.item),
        }),
        file: field("file", "unknown", labels.file, {
            optional: true,
            description: "The first file reference; absent without files",
        }),
        count: field("count", "number", labels.count),
        taskHid: field("taskHid", "string", "Task hid"),
        submittedBy: field("submittedBy", "reference", "Submitted by", {
            reference: { type: "Content__system__users" },
            description: "Hid of the user who completed the task",
        }),
        button: field("button", "string", "Pressed button", {
            description: "Key of the button that completed the task",
        }),
    };
}

/** The outputs of the resumed run: the handed-over files (none for a custom button) next to who
 *  pressed which button. */
export function fileTaskResumeOutcome(resumePayload: Record<string, unknown> | undefined): INodeOutcome {
    const outcome = taskResumeOutcome(resumePayload, { withValues: false });
    const files: ITaskFileReference[] = outcome.branch === undefined && Array.isArray(resumePayload?.files)
        ? (resumePayload.files as unknown[]).filter(isTaskFileReference)
        : [];
    return {
        ...outcome,
        outputs: {
            files,
            ...(files.length > 0 ? { file: files[0] } : {}),
            count: files.length,
            ...outcome.outputs,
        },
    };
}

/**
 * Create (or, after a lost claim, reuse) the node's task — a form task without a form that takes
 * files by `intake` and carries `presentation` — deliver a fresh one by the node's mode and park
 * the job on it.
 */
export async function suspendForFileTask(args: Pick<INodeExecuteArgs, "workflow" | "config" | "inputs" | "node" | "jobId" | "user" | "context" | "log"> & {
    nodeLabel: string;
    intake: IWorkflowTaskFileIntake;
    presentation: IWorkflowTaskPresentation;
    icon: string;
}): Promise<INodeOutcome> {
    const { workflow, config, inputs, node, jobId, user, context, log, nodeLabel } = args;
    const { openOn, stored } = taskDelivery(config.mode);
    const { task, created } = await createOrReuseTask({
        jobId,
        nodeId: node.id,
        build: async () => ({
            title: requiredString(nodeLabel, inputs, "title"),
            description: optionalString(nodeLabel, inputs, "description"),
            kind: "form",
            ...(stored ? { openOn: stored } : {}),
            fileIntake: args.intake,
            presentation: args.presentation,
            assigneeRole: await resolveAssignee({ raw: inputs, key: "assigneeRole", context, nodeLabel }),
            due: optionalDate(nodeLabel, inputs, "due"),
            buttons: fileTaskButtons(config.buttons),
            cancellable: workflow.cancellable,
            dialogSize: "small",
            author: user._hid.toString(),
        }),
    });
    log("info", `${nodeLabel}: task ${String(task._hid)} ${created ? "created" : "reused"} for role ${String(task.assigneeRole)}`);

    // Delivery only for a freshly created task: an idempotent re-run
    // must not notify or pop the dialog twice.
    if (created) { await deliverTask({ task, openOn, user, log, icon: args.icon }); }
    return suspendForTask(task);
}
