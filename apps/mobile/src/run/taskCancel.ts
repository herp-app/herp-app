import type { IWorkflowTaskWire } from "herp-types";
import { HttpError, OfflineError } from "../session/sessionClient";

/**
 * @file Cancelling a task from Open tasks: which rows offer the swipe to cancel, the task's cancel
 * route (`POST /workflows/tasks/:id/cancel`, which cancels the whole workflow run) and the text the
 * phone shows when it fails. Pure module.
 */

/** An open task its workflow marks cancellable (the workflow's "Cancellable" setting when the task was created). */
export function taskIsCancellable(task: Pick<IWorkflowTaskWire, "status" | "cancellable">): boolean {
    return task.status === "open" && task.cancellable === true;
}

/** The cancel route of a task. */
export function taskCancelPath(taskHid: string): string {
    return `/workflows/tasks/${encodeURIComponent(taskHid)}/cancel`;
}

/** What the phone says when a cancel fails. */
export function taskCancelFailureText(error: unknown): string {
    if (error instanceof OfflineError) return "Server not reachable";
    if (error instanceof HttpError) {
        if (error.status === 403) return "This task cannot be cancelled";
        if (error.status === 404) return "The task is gone";
        return error.message;
    }
    return "Could not cancel the task";
}
