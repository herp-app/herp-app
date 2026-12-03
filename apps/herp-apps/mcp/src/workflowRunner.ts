import type { IWorkflowStart } from "./taskRegistry.js";

/**
 * @file Runs the workflow AI tasks behind the MCP tools: starts the task's workflow through its
 * manual trigger with the connector it is given, so as the caller, whose execute right decides.
 * The trigger data holds only the task's input keys. A start is asynchronous: the answer is the job
 * id, not the result of the job. A start the workflow's concurrency policy drops is an error. The
 * start takes the abort signal of the tool call; a start the core already received still runs.
 */

/** The slice of a connector the workflow tools need (mockable in specs). */
export interface IWorkflowSource {
    rest: { post<T>(path: string, content: unknown, options?: { signal?: AbortSignal }): Promise<{ data: T }> };
}

interface ITriggerResult {
    jobId?: unknown;
    dropped?: boolean;
}

/**
 * The trigger data out of a call: only the task's input keys, each as text, a number or true/false.
 * null counts as left out, since models that fill every parameter send it for the unused ones.
 *
 * @throws Error when the input names another key, or holds a value that is no plain one.
 */
function dataOf(start: IWorkflowStart, input: Record<string, unknown>): Record<string, unknown> {
    const refused = Object.keys(input).filter((key) => !start.inputFields.includes(key));
    if (refused.length > 0) {
        throw new Error(`Keys this workflow does not take: ${refused.join(", ")}. Input keys: ${start.inputFields.join(", ") || "none"}.`);
    }
    const set = Object.entries(input).filter(([, value]) => value !== undefined && value !== null);
    const odd = set.find(([, value]) => !["string", "number", "boolean"].includes(typeof value));
    if (odd) {
        throw new Error(`"${odd[0]}" must be text, a number or true/false.`);
    }
    return Object.fromEntries(set);
}

/**
 * Starts the workflow of a task and answers its job id. The job runs on after the answer; the
 * caller cannot read it with the execute right alone, so no result is waited for.
 *
 * @throws Error when the input is refused (see dataOf), or when the workflow dropped the start.
 */
export async function runWorkflowTask(connector: IWorkflowSource, start: IWorkflowStart, input: Record<string, unknown>, signal?: AbortSignal): Promise<{ jobId: string }> {
    const data = dataOf(start, input);
    const result = (await connector.rest.post<ITriggerResult>(`/workflows/${start.workflow}/trigger`, {
        source: "manual",
        ...(start.trigger ? { trigger: start.trigger } : {}),
        data,
    }, { signal })).data;
    if (result.dropped || result.jobId === undefined || result.jobId === null || result.jobId === "") {
        throw new Error("The workflow did not start: it is already running and takes no second start now.");
    }
    return { jobId: String(result.jobId) };
}
