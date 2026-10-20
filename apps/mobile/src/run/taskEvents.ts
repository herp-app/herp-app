import type { IWorkflowTaskWire } from "herp-types";
import { taskPresentation } from "./taskPresentation";

/**
 * @file Task signals on `/events/workflowTask`, which task, if any, the phone opens for one, and
 * whether it may open over what is on screen right now.
 * The server sends only `{ source: ["workflowTask", <role>], action, payload: { content: <task
 * hid>, data: <role> } }` to members of the role (WorkflowTaskResolver guard); the task itself
 * comes from the permission-gated open-task list. Pure module.
 */

export const WORKFLOW_TASK_SOURCE = "workflowTask";

export type WorkflowTaskEventAction = "create" | "update" | "open";

const ACTIONS: ReadonlyArray<WorkflowTaskEventAction> = ["create", "update", "open"];

export interface IWorkflowTaskSignal {
    action: WorkflowTaskEventAction;
    taskHid: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The signal of one `log` event, or undefined when it is none. */
export function parseWorkflowTaskEvent(raw: unknown): IWorkflowTaskSignal | undefined {
    if (!isRecord(raw)) return undefined;
    const source = raw.source;
    if (!Array.isArray(source) || source[0] !== WORKFLOW_TASK_SOURCE) return undefined;
    const action = raw.action;
    if (typeof action !== "string" || !ACTIONS.includes(action as WorkflowTaskEventAction)) return undefined;
    const payload = raw.payload;
    if (!isRecord(payload) || typeof payload.content !== "string" || payload.content.length === 0) return undefined;
    return { action: action as WorkflowTaskEventAction, taskHid: payload.content };
}

/** Whether a signal can open a task on its own; anything else only refreshes Open tasks. */
export function mayAutoOpen(signal: IWorkflowTaskSignal): boolean {
    return signal.action === "create" || signal.action === "open";
}

export interface ITaskEventContext {
    /** The job was fired on this phone. */
    isFiredHere(jobId: string): boolean;
    /** The task was already shown here (by the watcher, an earlier event or a tap). */
    isHandled(taskHid: string): boolean;
}

/**
 * The task the idle, foreground phone opens for a signal, given the fresh open-task list:
 * - `open` (the server's announcement for "On all devices"): the announced task.
 * - `create`: the task, when it opens on its own here, i.e. a "triggering device" task of a job
 *   this phone fired (or an "all devices" task, whose `open` follows; the handled set dedupes).
 * Never a task already shown here, and never one that is not open any more.
 */
export function taskToOpenForSignal(
    signal: IWorkflowTaskSignal,
    tasks: ReadonlyArray<IWorkflowTaskWire>,
    context: ITaskEventContext,
): IWorkflowTaskWire | undefined {
    if (!mayAutoOpen(signal) || context.isHandled(signal.taskHid)) return undefined;
    const task = tasks.find((candidate) => candidate._hid === signal.taskHid);
    if (!task || task.status !== "open") return undefined;
    if (signal.action === "open") return task;
    const firedHere = typeof task.jobId === "string" && context.isFiredHere(task.jobId);
    return taskPresentation(task, { firedHere }).kind === "inboxOnly" ? undefined : task;
}

/**
 * What is on screen when a task could open on its own:
 * - `idle`: nothing (no run, page, sheet or tenant switch).
 * - `userPages`: only pages the user is working in; no run follows a job.
 * - `busy`: a run, a sheet or a tenant switch.
 */
export type TaskOpenSlot = "idle" | "userPages" | "busy";

/**
 * Whether a task that opens on its own may take the screen now. While idle: yes. Over the
 * user's own pages only a task of a job this phone fired — a page fired it (`jobFired`) and its
 * run stopped watching (slow job, other wait) before the task came; it replaces the pages just
 * as the run would have. Never while busy.
 */
export function mayOpenInSlot(task: Pick<IWorkflowTaskWire, "jobId">, slot: TaskOpenSlot, isFiredHere: (jobId: string) => boolean): boolean {
    if (slot === "idle") return true;
    if (slot === "userPages") return typeof task.jobId === "string" && isFiredHere(task.jobId);
    return false;
}
