import axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";
import { appSafeName } from "herp-types/utils";

/**
 * @file The clients for an app's own api, reached through the core at `/apps/<safeName>/api`:
 * `createAppApi` (axios, for plain requests) and `appFetch` (fetch, for answers that arrive in
 * pieces, such as a server-sent event stream). Both authenticate with the embedded token.
 */

type MintResponse = { token: string };

/** Asks the core for an embedded token of the app, as the user of the session. */
async function mintEmbeddedToken(safeName: string): Promise<string> {
    const res = await axios.post<MintResponse>(
        `/api/apps/${safeName}/embedded-token`,
        {},
        { withCredentials: true },
    );
    return res.data.token;
}

/**
 * An axios instance for an app's own API, reached through the core at `/apps/<safeName>/api`.
 *
 * Authentication is a short-lived app-bound token the core mints from the session cookie
 * (`POST /api/apps/<name>/embedded-token`), refreshed once on a 401. It works wherever the core's
 * cookie is present: in a widget rendered by the host, and in an app page embedded in an iframe.
 *
 * `appName` may be the app's real name (`pricing.herp.app`) or its url-safe form.
 */
export function createAppApi(appName: string): AxiosInstance {
    const safeName = appSafeName(appName);
    const api = axios.create({
        baseURL: `/apps/${safeName}/api`,
        withCredentials: true,
    });

    let embeddedToken: string | null = null;
    let refreshInFlight: Promise<string> | null = null;

    async function refreshEmbeddedToken(): Promise<string> {
        embeddedToken = await mintEmbeddedToken(safeName);
        return embeddedToken;
    }

    api.interceptors.request.use(async (config) => {
        if (!embeddedToken) {
            embeddedToken = await refreshEmbeddedToken();
        }
        config.headers.Authorization = `Bearer ${embeddedToken}`;
        return config;
    });

    api.interceptors.response.use(
        (r) => r,
        async (error: { response?: { status?: number }; config: AxiosRequestConfig & { __retried?: boolean } }) => {
            const status = error?.response?.status;
            const original = error.config;

            if (status === 401 && original && !original.__retried) {
                original.__retried = true;

                refreshInFlight =
                    refreshInFlight ??
                    refreshEmbeddedToken().finally(() => {
                        refreshInFlight = null;
                    });

                const newToken = await refreshInFlight;
                original.headers ??= {};
                original.headers.Authorization = `Bearer ${newToken}`;

                return api.request(original);
            }

            throw error;
        },
    );

    return api;
}

/**
 * A `fetch` against an app's own API, for answers that arrive in pieces (a server-sent event
 * stream): axios in the browser hands out an answer only when it is complete.
 *
 * `path` is relative to `/apps/<safeName>/api`. Every call mints its own embedded token and sends
 * it as a Bearer header; on a 401 it mints once more and sends the request again, so a body must
 * be a value that can be sent twice (a string, not a stream). The Response comes back untouched:
 * the caller checks the status and reads the body. `init.signal` ends the request and the stream.
 */
export async function appFetch(appName: string, path: string, init: RequestInit = {}): Promise<Response> {
    const safeName = appSafeName(appName);
    const url = `/apps/${safeName}/api${path.startsWith("/") ? path : `/${path}`}`;

    const send = async (): Promise<Response> => {
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${await mintEmbeddedToken(safeName)}`);
        return fetch(url, { ...init, headers });
    };

    const response = await send();
    if (response.status !== 401) {
        return response;
    }
    // The refused answer is dropped unread, so its connection is free again.
    await response.body?.cancel().catch(() => undefined);
    return send();
}
