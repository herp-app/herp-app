import type { IListResponse, IWorkflowTaskWire } from "herp-types";
import Axios from "axios";
import Config from "../../Config";

/** The caller's open workflow tasks (role-scoped, newest first). */
export async function fetchMyWorkflowTasks(): Promise<IWorkflowTaskWire[]> {
    const response = await Axios.get<IListResponse<IWorkflowTaskWire>>(`${Config.backend_uri}/workflows/tasks`);
    return response.data.data ?? [];
}

/** Submit a task's form values — wakes the waiting job and completes the
 *  task for the whole assignee role. Throws on rejection (validation error,
 *  already completed, job no longer waiting). */
export async function submitWorkflowTask(taskHid: string, values: Record<string, unknown>): Promise<void> {
    await Axios.post(`${Config.backend_uri}/workflows/tasks/${taskHid}/submit`, { values });
}

/** Abort the waiting workflow from a task (assignees only; the task must
 *  carry `allowCancel`). The job ends cancelled, the cascade closes every
 *  open task of the job. */
export async function abortWorkflowTask(taskHid: string): Promise<void> {
    await Axios.post(`${Config.backend_uri}/workflows/tasks/${taskHid}/abort`, {});
}
