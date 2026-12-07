import type { IListResponse, IWorkflowTaskFileWire, IWorkflowTaskWire } from "herp-types";
import Axios from "axios";
import Config from "../../Config";

/**
 * @file REST calls of workflow user tasks shared by the desktop dialog and the mobile task page:
 * the caller's open tasks, the submit through a dialog button, the cancel of a task its workflow
 * marks cancellable, and the files of a task that takes files (upload with progress, removal, the
 * read URL for previews).
 */

/** The caller's open workflow tasks (role-scoped, newest first). */
export async function fetchMyWorkflowTasks(): Promise<IWorkflowTaskWire[]> {
    const response = await Axios.get<IListResponse<IWorkflowTaskWire>>(`${Config.backend_uri}/workflows/tasks`);
    return response.data.data ?? [];
}

/** Complete a task via one of its dialog buttons — wakes the waiting job on
 *  the button's branch and completes the task for the whole assignee role.
 *  Submitting buttons deliver (validated) form values, dismiss buttons an
 *  empty object. Throws on rejection (validation error, already completed,
 *  job no longer waiting, too few files). */
export async function submitWorkflowTask(taskHid: string, values: Record<string, unknown>, button?: string): Promise<void> {
    await Axios.post(`${Config.backend_uri}/workflows/tasks/${taskHid}/submit`, { values, ...(button ? { button } : {}) });
}

/** Cancel a task its workflow marks cancellable. This cancels the whole workflow run; records it
 *  already created stay. Throws on refusal (not cancellable, no longer open). */
export async function cancelWorkflowTask(taskHid: string): Promise<void> {
    await Axios.post(`${Config.backend_uri}/workflows/tasks/${taskHid}/cancel`);
}

/** Upload a file to an open task that takes files; resolves with the file as the task lists it.
 *  Throws on refusal (type, count, size, task no longer open). */
export async function uploadWorkflowTaskFile(taskHid: string, file: File, onProgress?: (percent: number) => void): Promise<IWorkflowTaskFileWire> {
    const form = new FormData();
    form.append("file", file, file.name);
    const response = await Axios.post<IWorkflowTaskFileWire>(`${Config.backend_uri}/workflows/tasks/${taskHid}/files`, form, {
        onUploadProgress: (event) => {
            if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
        },
    });
    return response.data;
}

/** Remove a file from an open task. */
export async function removeWorkflowTaskFile(taskHid: string, fileId: string): Promise<void> {
    await Axios.delete(`${Config.backend_uri}/workflows/tasks/${taskHid}/files/${fileId}`);
}

/** URL of a task file's bytes (inline; readable by `<img>` through the media cookie). */
export function workflowTaskFileUrl(taskHid: string, fileId: string): string {
    return `${Config.backend_uri}/workflows/tasks/${taskHid}/files/${fileId}`;
}
