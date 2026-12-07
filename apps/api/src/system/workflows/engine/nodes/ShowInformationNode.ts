import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNode, IWorkflowTaskDisplayTarget } from "herp-types";
import type Workflow from "../../Workflow.js";
import { WORKFLOW_NODE_TYPES, WORKFLOW_TASK_DIALOG_SIZES, hidType, parseContentType, workflowTaskAcknowledgeButtons, workflowTaskDialogSize } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import DisplayService from "../../../displays/DisplayService.js";
import EntityService from "../../../entities/EntityService.js";
import { hidOf } from "../../../utils/helper.js";
import { checkableName } from "./configValidation.js";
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
 * @file Node type `workflow/data/showInformation`: shows one record in a Display on the
 * assignee's device as a `display` task (no form) and parks the job until the assignee presses
 * an acknowledge button; custom buttons fire their own branch. The client reads the record under
 * the assignee's own permissions — the engine never reads it. Always suspends, so it is refused
 * inside loop containers at save.
 */

const NODE_LABEL = "Show information node";

/** Bundle and entity name of a content hid (`Content__<bundle>__<entity>.<id>`); undefined for
 *  anything else. */
function contentEntityRef(contentId: string): { bundle: string; entity: string } | undefined {
    return parseContentType(hidType(contentId));
}

/** The `contentId` input: a content hid string, or a populated record (`{_hid}`) a pill may
 *  resolve to. */
function requiredContentId(inputs: Record<string, unknown>): string {
    const raw = inputs.contentId;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const hid = hidOf(raw);
        if (hid) { return hid; }
    }
    return requiredString(NODE_LABEL, inputs, "contentId");
}

/**
 * Resolve what the task shows: the record's entity must exist; a configured Display must exist
 * and, when it is bound to an entity, to the record's entity; without one the entity's default
 * display (fallback: its first display) is used. Throws a readable error otherwise.
 */
function resolveDisplayTarget(contentId: string, configuredDisplay: string | undefined): IWorkflowTaskDisplayTarget {
    const ref = contentEntityRef(contentId);
    if (!ref) {
        throw new Error(`${NODE_LABEL}: contentId "${contentId}" is not a record hid (Content__<bundle>__<entity>.<id>)`);
    }
    const entity = EntityService.getInstance().getEntityByName(ref.bundle, ref.entity);
    if (!entity) {
        throw new Error(`${NODE_LABEL}: contentId "${contentId}" belongs to the unknown entity ${ref.bundle}/${ref.entity}`);
    }
    const entityHid = hidOf(entity._hid);
    if (configuredDisplay) {
        const display = DisplayService.getInstance().getDisplayById(configuredDisplay);
        if (!display) {
            throw new Error(`${NODE_LABEL}: the configured Display "${configuredDisplay}" does not exist`);
        }
        const boundEntity = display.entity.toString();
        if (boundEntity && boundEntity !== entityHid) {
            throw new Error(`${NODE_LABEL}: the Display "${display.label ?? display.name}" shows records of another entity `
                + `than contentId "${contentId}" (${ref.bundle}/${ref.entity}) — pick a Display of that entity or leave it empty`);
        }
        return { contentId, display: display._hid.toString() };
    }
    const fallback = DisplayService.getInstance().getDefaultDisplayForEntity(entity);
    if (!fallback) {
        throw new Error(`${NODE_LABEL}: the entity ${ref.bundle}/${ref.entity} of contentId "${contentId}" has no Display — `
            + "configure one on the node or create a Display for the entity");
    }
    return { contentId, display: fallback._hid.toString() };
}

/**
 * Shows a record to a role or user (empty = the triggering user) and waits for an explicit
 * acknowledge. The task is of kind `display`: it carries the resolved display target instead of
 * a form, and a submission takes no values. Closing the dialog/page never acknowledges — only a
 * button does. On the resumed run the node publishes who acknowledged with which button.
 */
export class ShowInformationNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.showInformation,
        group: "data",
        label: "Show information",
        description: "Show a record in a Display to a user and wait until they acknowledge it",
        icon: "info",
    };

    public override readonly summary = ["{inputs.title}"];

    /** Completes only when an assignee submits — never inside a loop body. */
    public override readonly alwaysSuspends = true;

    public override readonly initialConfig = { ...USER_TASK_INITIAL_CONFIG };

    public override readonly configurationSchema = {
        display: field("display", "reference", "Display", {
            optional: true,
            reference: { type: "Display" },
            description: "Display the record is shown in; empty = the default display of the record's entity "
                + "(fallback: its first display)",
        }),
        mode: deliveryModeField(),
        dialogSize: field("dialogSize", "enumeration", "Dialog size", {
            optional: true,
            items: { small: "Small", medium: "Medium", large: "Large (default)", full: "Full width" },
            description: "How wide the dialog opens on the desktop. Every size still fits a smaller screen",
        }),
        // The designer derives extra branch handles from the custom keys
        // (workflowTaskButtonBranches); the engine releases the pressed key.
        buttons: field("buttons", "multiple", "Buttons", {
            optional: true,
            description: "Ordered acknowledge buttons (default: one \"OK\"). The standard button (key \"submit\") "
                + "fires the default branch; every other button gets its own branch. Closing never acknowledges",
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
        contentId: field("contentId", "string", "Content id", {
            description: "Record to show (a content hid) — e.g. a pill of a fetched or created record",
        }),
        assigneeRole: field("assigneeRole", "reference", "Assignee (role or user; empty = triggering user)", {
            optional: true,
            reference: { type: "Content__system__roles" },
            description: "Role whose holders get the task, or a user hid (resolves to the user's personal role). "
                + "Empty: the user who triggered the run",
        }),
        due: field("due", "date", "Due", { optional: true }),
    };

    public override readonly outputSchema = {
        taskHid: field("taskHid", "string", "Task hid"),
        submittedBy: field("submittedBy", "reference", "Acknowledged by", {
            reference: { type: "Content__system__users" },
            description: "Hid of the user who acknowledged the information",
        }),
        button: field("button", "string", "Pressed button", {
            description: "Key of the button that acknowledged the task",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        // A statically bound Display must exist (the entity match needs the
        // record, so it is checked at execute).
        const display = (node.config as { display?: unknown } | undefined)?.display;
        if (!checkableName(display)) { return; }
        if (!DisplayService.getInstance().getDisplayById(display)) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown Display "${display}"`);
        }
    }

    public async execute({ workflow, config, inputs, node, jobId, user, context, resuming, resumePayload, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        // The acknowledge woke the job: publish who pressed which button; a
        // display task carries no values.
        if (resuming) { return taskResumeOutcome(resumePayload, { withValues: false }); }

        const { openOn, stored } = taskDelivery(config.mode);
        const configuredDisplay = checkableName(config.display) ? config.display : hidOf(config.display) || undefined;
        const { task, created } = await createOrReuseTask({
            jobId,
            nodeId: node.id,
            build: async () => ({
                title: requiredString(NODE_LABEL, inputs, "title"),
                description: optionalString(NODE_LABEL, inputs, "description"),
                kind: "display",
                ...(stored ? { openOn: stored } : {}),
                displayTarget: resolveDisplayTarget(requiredContentId(inputs), configuredDisplay),
                assigneeRole: await resolveAssignee({ raw: inputs, key: "assigneeRole", context, nodeLabel: NODE_LABEL }),
                due: optionalDate(NODE_LABEL, inputs, "due"),
                buttons: workflowTaskAcknowledgeButtons(config.buttons),
                cancellable: workflow.cancellable,
                // A Display needs room: large unless the author picks a valid
                // size (a cleared designer field stores null — still large).
                dialogSize: (WORKFLOW_TASK_DIALOG_SIZES as ReadonlyArray<unknown>).includes(config.dialogSize)
                    ? workflowTaskDialogSize(config.dialogSize)
                    : "large",
                author: user._hid.toString(),
            }),
        });
        log("info", `Display task ${String(task._hid)} ${created ? "created" : "reused"} for role ${String(task.assigneeRole)}`);

        // Delivery only for a freshly created task: an idempotent re-run
        // must not notify or pop the dialog twice.
        if (created) { await deliverTask({ task, openOn, user, log, icon: "info" }); }
        return suspendForTask(task);
    }
}
