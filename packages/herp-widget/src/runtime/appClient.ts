import axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";
import { appSafeName } from "herp-types/utils";

type MintResponse = { token: string };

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

    async function mintEmbeddedToken(): Promise<string> {
        const res = await axios.post<MintResponse>(
            `/api/apps/${safeName}/embedded-token`,
            {},
            { withCredentials: true },
        );
        embeddedToken = res.data.token;
        return embeddedToken;
    }

    api.interceptors.request.use(async (config) => {
        if (!embeddedToken) {
            embeddedToken = await mintEmbeddedToken();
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
                    mintEmbeddedToken().finally(() => {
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
