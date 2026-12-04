import type { IChatApi, IChatRequest } from "./turnClient.js";

/**
 * @file The api the panel's turn client talks through, made from the panel's `appFetch` (the host
 * binds it to the app and signs every request as the user). It has the slice of an axios instance
 * the client uses: JSON goes out and comes back, query values become the query string, and a
 * refused request throws an error that carries `response.status` and `response.data`, where the
 * client reads the app's reason.
 */

/** The request options the api hands to `appFetch` (a slice of `RequestInit`). */
export interface IFetchInit {
    method: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
}

/** The slice of a fetch `Response` the api reads. */
export interface IFetchAnswer {
    status: number;
    ok: boolean;
    json(): Promise<unknown>;
}

export type FetchFunction = (path: string, init?: IFetchInit) => Promise<IFetchAnswer>;

/** A refused request, shaped like an axios error where the turn client reads it. */
class RefusedRequest extends Error {
    readonly response: { status: number; data: unknown };

    constructor(status: number, data: unknown) {
        super(`The app answered HTTP ${status}.`);
        this.name = "RefusedRequest";
        this.response = { status, data };
    }
}

/** The path with the query values. */
function withParams(path: string, params: Record<string, number> | undefined): string {
    if (!params) return path;
    const query = Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
    return query ? `${path}?${query}` : path;
}

/** The answer's JSON, or nothing for an answer without one. */
async function bodyOf(answer: IFetchAnswer): Promise<unknown> {
    try {
        return await answer.json();
    } catch {
        return undefined;
    }
}

export function createFetchApi(fetch: FetchFunction): IChatApi {
    const send = async <T>(path: string, init: IFetchInit): Promise<{ data: T }> => {
        const answer = await fetch(path, init);
        const data = await bodyOf(answer);
        if (!answer.ok) throw new RefusedRequest(answer.status, data);
        return { data: data as T };
    };
    const options = (config: IChatRequest | undefined) => ({
        ...(config?.signal ? { signal: config.signal } : {}),
    });

    return {
        get: <T>(url: string, config?: IChatRequest) => send<T>(withParams(url, config?.params), {
            method: "GET",
            ...(config?.headers ? { headers: config.headers } : {}),
            ...options(config),
        }),
        post: <T>(url: string, data?: unknown, config?: IChatRequest) => send<T>(withParams(url, config?.params), {
            method: "POST",
            body: JSON.stringify(data ?? {}),
            headers: { "Content-Type": "application/json", ...config?.headers },
            ...options(config),
        }),
    };
}
