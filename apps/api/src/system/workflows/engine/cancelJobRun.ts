import JobStore from "./JobStore.js";
import JobDocumentService from "./JobDocumentService.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";

/**
 * @file Cancels a workflow job together with its open user tasks. Shared by the admin's job cancel
 * (WorkflowResolver) and the assignee's task cancel (WorkflowTaskResolver), so both end a run the
 * same way. Permission-less: the resolvers check who may cancel.
 */

/**
 * Cancel a job that has not ended yet. Its open tasks leave the inboxes and their parked files are
 * released. A pending or suspended job ends right away and the change is mirrored into its live
 * document; a running job stops between two nodes (the engine cancels its tasks again there, which
 * touches only tasks that are still open). Cancelling runs no undo: records the job already
 * created stay. Returns false when the job had already ended or does not exist.
 */
export async function cancelJobRun(jobId: string): Promise<boolean> {
    const cancelled = await JobStore.getInstance().requestCancel(jobId);
    if (!cancelled) {
        return false;
    }
    await WorkflowTaskService.getInstance().cancelForJob(jobId);
    // Only with an observer: otherwise even the re-read would be wasted work.
    if (JobDocumentService.getInstance().isObserved(jobId)) {
        const updated = await JobStore.getInstance().getById(jobId);
        if (updated) {
            JobDocumentService.getInstance().publish(updated);
        }
    }
    return true;
}
