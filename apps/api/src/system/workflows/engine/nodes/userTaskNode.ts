import type { INodeExecuteArgs, INodeOutcome } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type User from "../../../user/User.js";
import type { IWorkflowTaskInput, IWorkflowTaskRecord } from "../../tasks/WorkflowTaskService.js";
import type { IField } from "../../../fields/Field.js";
import type { WorkflowTaskDeliveryMode, WorkflowTaskOpenOn } from "herp-types";
import { randomUUID } from "crypto";
import { WORKFLOW_TASK_DELIVERY_MODES, WORKFLOW_TASK_SUBMIT_KEY, workflowTaskOpenOn } from "herp-types";
import NotificationResolver from "../../../../resolvers/NotificationResolver.js";
import WorkflowTaskService from "../../tasks/WorkflowTaskService.js";
import { resolveRecipientRole } from "./recipientRole.js";
import { optionalString } from "./nodeInputs.js";
import { field } from "./nodeFields.js";

/**
 * @file Shared steps of node types that park a job on a user task (Ask user input, Show
 * information, Scan code, Capture photo, Scan document): the shared "Open automatically" config
 * field, resolve the assignee (empty = the triggering user), create the task or reuse the one a
 * lost claim already created, deliver it by its `openOn`, suspend the job and publish the
 * submission when the job wakes.
 */

/** Designer labels of the delivery modes, in dropdown order. */
const DELIVERY_MODE_ITEMS: Readonly<Record<WorkflowTaskDeliveryMode, string>> = {
    triggerDevice: "On the triggering device",
    direct: "On all devices",
    inbox: "Hidden on all devices",
};

/** Creation-time preset of user-task nodes: new nodes open on the triggering device (see
 *  `WorkflowNodeType.initialConfig`). */
export const USER_TASK_INITIAL_CONFIG: Readonly<{ mode: WorkflowTaskDeliveryMode }> = { mode: "triggerDevice" };

/**
 * The "Open automatically" config field (`mode`) of user-task nodes. No defaultValue: the
 * form would write it into every existing node on its next save — new nodes get their preset
 * via {@link USER_TASK_INITIAL_CONFIG}.
 */
export function deliveryModeField(): IField {
    return field("mode", "enumeration", "Open automatically", {
        optional: true,
        items: { ...DELIVERY_MODE_ITEMS },
        description: "Where the task opens on its own; it always also waits in the assignees' open tasks. "
            + "On the triggering device: the device that started the run opens it, no notification. "
            + "On all devices: it opens on every online device of the assignees, no notification. "
            + "Hidden on all devices: it opens nowhere and the assignee role gets a notification. "
            + "Nothing chosen (nodes saved before this choice): as before — the role gets a notification "
            + "and only a phone that started the run itself opens it",
    });
}

/**
 * The delivery of a node's `mode`: `openOn` drives {@link deliverTask}; `stored` is what the
 * task records. An absent mode keeps the behaviour of nodes saved before the choice existed —
 * delivered like `inbox` (notification) while the task carries NO `openOn`, so clients can
 * still tell it from an explicit "Hidden on all devices".
 */
export function taskDelivery(mode: unknown): { openOn: WorkflowTaskOpenOn; stored?: WorkflowTaskOpenOn } {
    const openOn = workflowTaskOpenOn(mode);
    const chosen = (WORKFLOW_TASK_DELIVERY_MODES as ReadonlyArray<unknown>).includes(mode);
    return { openOn, ...(chosen ? { stored: openOn } : {}) };
}

/**
 * The assignee role of a task. The raw input is a role hid or a user hid (a user resolves to
 * the personal role, see {@link resolveRecipientRole}). An empty input means the triggering
 * user: `context.trigger.actor`. Throws a readable error when neither exists (e.g. a cron
 * start has no actor).
 */
export async function resolveAssignee(args: {
    raw: Record<string, unknown>;
    key: string;
    context: JobContext;
    nodeLabel: string;
}): Promise<string> {
    const configured = optionalString(args.nodeLabel, args.raw, args.key);
    if (configured) { return resolveRecipientRole(configured, args.nodeLabel); }
    const rawActor = args.context.data.trigger?.actor;
    const actor = rawActor === undefined || rawActor === null ? "" : String(rawActor);
    if (actor.length === 0) {
        throw new Error(`${args.nodeLabel}: no assignee is set and the trigger has no acting user to fall back to `
            + "(e.g. a cron start) — set an assignee role or user");
    }
    return resolveRecipientRole(actor, args.nodeLabel);
}

/**
 * The open task this node already created for the job, or a new one. Idempotent: a lost claim
 * re-runs the node, which must reuse the task instead of duplicating it. `build` runs only when
 * a task is created, so assignee resolution and input checks never run for a reused task.
 */
export async function createOrReuseTask(args: {
    jobId: string;
    nodeId: string;
    build: () => Promise<Omit<IWorkflowTaskInput, "jobId" | "nodeId">>;
}): Promise<{ task: IWorkflowTaskRecord; created: boolean }> {
    const existing = await WorkflowTaskService.getInstance().findOpenForNode(args.jobId, args.nodeId);
    if (existing) { return { task: existing, created: false }; }
    const input = await args.build();
    const task = await WorkflowTaskService.getInstance().create({ ...input, jobId: args.jobId, nodeId: args.nodeId });
    return { task, created: true };
}

/**
 * Deliver a freshly created task by its `openOn` (never call it for a reused task — that would
 * notify or pop the dialog twice). The task waits in the inbox in every case.
 * - `allDevices`: an `open` event asks every online assignee to open it; no notification.
 * - `triggerDevice`: nothing — the client that fired the trigger knows the job id and opens it.
 * - `none`: the assignee role is notified.
 * A failed notification (e.g. a missing permission of the run-as user) is logged and never
 * fails the node: the task is the primary artifact.
 */
export async function deliverTask(args: {
    task: IWorkflowTaskRecord;
    openOn: WorkflowTaskOpenOn;
    user: User;
    log: INodeExecuteArgs["log"];
    icon?: string;
}): Promise<void> {
    if (args.openOn === "allDevices") {
        WorkflowTaskService.getInstance().announceDirectOpen(args.task);
        return;
    }
    if (args.openOn === "triggerDevice") { return; }
    try {
        await NotificationResolver.getInstance().createNotification({
            user: args.user,
            input: {
                recipientRole: String(args.task.assigneeRole),
                title: args.task.title,
                message: args.task.description ?? args.task.title,
                icon: args.icon ?? "assignment_ind",
                type: "workflowTask",
            },
        });
    } catch (error) {
        args.log("warning", `Task notification failed: ${error instanceof Error ? error.message : String(error)}`);
    }
}

/** Park the job on the task. The correlation token lives ONLY in the wait state (with the task
 *  hid for the submit-side correlation check) — never on the task record. */
export function suspendForTask(task: IWorkflowTaskRecord): INodeOutcome {
    return {
        suspend: {
            reason: "userTask",
            token: randomUUID(),
            payload: { taskHid: String(task._hid) },
        },
    };
}

/** The outcome of the resumed run: publish the submission (`values`, `taskHid`, `submittedBy`,
 *  `button`); the standard submit key fires the default branch, every custom button its own.
 *  `withValues: false` leaves `values` out (display tasks take none). */
export function taskResumeOutcome(resumePayload: Record<string, unknown> | undefined, options: { withValues?: boolean } = {}): INodeOutcome {
    const button = String(resumePayload?.button ?? WORKFLOW_TASK_SUBMIT_KEY);
    return {
        outputs: {
            ...(options.withValues !== false ? { values: resumePayload?.values ?? {} } : {}),
            taskHid: String(resumePayload?.taskHid ?? ""),
            submittedBy: String(resumePayload?.submittedBy ?? ""),
            button,
        },
        ...(button !== WORKFLOW_TASK_SUBMIT_KEY ? { branch: button } : {}),
    };
}
