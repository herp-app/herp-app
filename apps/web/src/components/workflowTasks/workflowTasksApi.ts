import type { IListResponse, IWorkflowTaskWire } from "herp-types";
import Axios from "axios";
import Config from "../../Config";

/** The caller's open workflow tasks (role-scoped, newest first). */
export async function fetchMyWorkflowTasks(): Promise<IWorkflowTaskWire[]> {
    const response = await Axios.get<IListResponse<IWorkflowTaskWire>>(`${Config.backend_uri}/workflows/tasks`);
    return response.data.data ?? [];
}

/** Complete a task via one of its dialog buttons — wakes the waiting job on
 *  the button's branch and completes the task for the whole assignee role.
 *  Submitting buttons deliver (validated) form values, dismiss buttons an
 *  empty object. Throws on rejection (validation error, already completed,
 *  job no longer waiting). */
export async function submitWorkflowTask(taskHid: string, values: Record<string, unknown>, button?: string): Promise<void> {
    await Axios.post(`${Config.backend_uri}/workflows/tasks/${taskHid}/submit`, { values, ...(button ? { button } : {}) });
}
