import axios from "axios";
import Config from "../Config";

let listener: {
    tokenRefresh: ((token: string) => void)[];
    tokenInvalid: (() => void)[];
} = {
    tokenInvalid: [],
    tokenRefresh: [],
}
let accessToken = "";

axios.interceptors.request.use(request => {
    if (accessToken) {
      request.headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return request;
}, error => {
    return Promise.reject(error);
});

axios.interceptors.response.use((response) => {
            return response;
}, async (error) => {
    if (error?.response?.status) {
        switch (error.response.status) {
                case 401:
                // refresh token
                if (String(error.request.responseURL).endsWith("/users/refresh")) {
                    for (const callback of listener.tokenInvalid) {
                        callback();
                    }
                    return;
                }

                const token = await refreshToken();
                if (token) {
                    // Retry the original request
                    error.config.headers['Authorization'] = `Bearer ${token}`;
                    return axios(error.config);
                }
                break;
        }
    }
    
    return Promise.reject(error);
});


export function onTokenRefreshListener(callback: (token: string) => void) {
    listener.tokenRefresh.push(callback);
}

export function offTokenRefreshListener(callback: (token: string) => void) {
    const index = listener.tokenRefresh.findIndex(c => c === callback);
    if (index >= 0) {
        listener.tokenRefresh.splice(index, 1);
    }
}

export function onTokenInvalidListener(callback: () => void) {
    listener.tokenInvalid.push(callback);
}

export function offTokenInvalidListener(callback: (token: string) => void) {
    const index = listener.tokenInvalid.findIndex(c => c === callback);
    if (index >= 0) {
        listener.tokenInvalid.splice(index, 1);
    }
}

export async function refreshToken(): Promise<string | undefined> {
    try {
        const authToken = await axios.post(`${Config.backend_uri}/users/refresh`, {});

        if (authToken?.data?.token) {
            accessToken = authToken.data.token;

            for (const callback of listener.tokenRefresh) {
                callback(accessToken);
            }

            return accessToken;
        }
    } catch (e: any) {
        // Only invalidate token if the server actually responded (e.g. 401).
        // Network errors mean the server is unreachable, not that the token is invalid.
        if (e?.response) {
            for (const callback of listener.tokenInvalid) {
                callback();
            }
        }
    }
}

// perform refreshToken once to get accessToken from stored cookie.
// Exposed as a promise so the UI can wait for it before deciding between LoginForm and authenticated UI.
// Skipped on /install — that flow runs unauthenticated and a refresh would only produce noise
// (failed /users/refresh, error toasts, server errors when the system isn't installed yet).
const skipInitialRefresh = typeof window !== "undefined" && window.location.pathname === "/install";
export const initialAuthPromise: Promise<void> = skipInitialRefresh
    ? Promise.resolve()
    : refreshToken().then(() => undefined, () => undefined);

export function getAccessToken() {
    return accessToken;
}

/**
 * Drops the in-memory access token. The request interceptor above injects it
 * into every request, so without this a signed-out session would keep talking
 * to the API as the previous user until the token expires.
 */
export function clearAccessToken() {
    accessToken = "";
}


export async function login(data: { 
    email: string;
    password: string;
    remember: boolean;
    deviceName: string;
},): Promise<string | undefined> {
    const authToken = await axios.post<{token: string}>(Config.backend_uri + '/users/login',
        data,
        {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
            },
        }
    );
    
    if (authToken?.data?.token) {
        accessToken = authToken.data.token;
        
        for (const callback of listener.tokenRefresh) {
            callback(authToken.data.token);
        }

        return authToken.data.token;
    }
}