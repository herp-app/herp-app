import type { IActionEndpointMode } from "./endpointRegistry.js";
import { GatewayError } from "./gatewayError.js";

/**
 * @file The action endpoints: `POST /<path>` starts the endpoint's workflow through its manual
 * trigger, as the calling user, so the workflow's execute right decides. The body is the trigger's
 * data: only the endpoint's input fields when it names some, the whole body otherwise. A start is
 * asynchronous; the answer is the job id. A start the workflow's concurrency policy drops is a 409.
 */

/** The slice of a user connector the action endpoints need (mockable in specs). */
export interface IActionSource {
    rest: { post<T>(path: string, content: unknown): Promise<{ data: T }> };
}

interface ITriggerResult {
    jobId?: string;
    dropped: boolean;
}

/** The trigger's data out of the body; a 400 for a body that is no object or sets another field. */
function dataOf(mode: IActionEndpointMode, body: unknown): Record<string, unknown> {
    if (body === undefined || body === null) return {};
    if (typeof body !== "object" || Array.isArray(body)) {
        throw new GatewayError(400, "The body must be a JSON object.");
    }
    if (mode.inputFields.length > 0) {
        const unknown = Object.keys(body).filter((key) => !mode.inputFields.includes(key));
        if (unknown.length > 0) {
            throw new GatewayError(400, `Fields this action does not take: ${unknown.join(", ")}. Input fields: ${mode.inputFields.join(", ")}.`);
        }
    }
    return body as Record<string, unknown>;
}

export async function runAction(connector: IActionSource, mode: IActionEndpointMode, body: unknown): Promise<{ jobId: string }> {
    const data = dataOf(mode, body);
    const result = (await connector.rest.post<ITriggerResult>(`/workflows/${mode.workflow}/trigger`, {
        source: "manual",
        ...(mode.trigger ? { trigger: mode.trigger } : {}),
        data,
    })).data;
    if (result.dropped || !result.jobId) {
        throw new GatewayError(409, "The workflow did not start: it is already running and takes no second start now.");
    }
    return { jobId: String(result.jobId) };
}
