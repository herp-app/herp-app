import type { ISystemLogMessage } from 'herp-types';
import { useEffect } from 'react';
import axios from 'axios';
import { useSystemLogMessage } from './SystemLogMessagesContext';
import { randomId } from './utils';

export default function SystemLogMessagesInterceptor() {
    const { addMessage } = useSystemLogMessage();

    useEffect(() => {
        const interceptorId = axios.interceptors.response.use(
            (response) => response,
            (error) => {
                // Skip cancelled requests (e.g. navigating away, AbortController)
                if (axios.isCancel(error) || error?.code === "ERR_CANCELED") {
                    return Promise.reject(error);
                }

                // Skip 401 errors (handled by tokenManager)
                if (error?.response?.status === 401) {
                    return Promise.reject(error);
                }

                const responseData = error?.response?.data;
                const status = error?.response?.status as number | undefined;
                const serverReadable = responseData?.readableOnUi ?? true;
                const isServerError = typeof status === "number" && status >= 500;

                // 5xx: surface SOMETHING to the user even when the backend
                // marked the error non-readable. Backend policy is "don't
                // leak internal details", which is correct — but it leaves
                // the user staring at a non-responsive UI. Override with a
                // generic, sanitized message so they know something failed.
                const readableOnUi = isServerError ? true : serverReadable;
                const message = isServerError && !serverReadable
                    ? "Server error. Please retry or contact your administrator."
                    : (responseData?.message ?? error?.message ?? "An unknown error occurred");
                const category = responseData?.category ?? "administration";
                const variant = responseData?.variant ?? "error";

                const logEntry: ISystemLogMessage = {
                    id: randomId(),
                    message,
                    category,
                    variant,
                    readableOnUi,
                    source: "server",
                    timestamp: new Date().toISOString(),
                };

                // Don't send to server since this error already came from server
                addMessage(logEntry, false);

                return Promise.reject(error);
            }
        );

        return () => {
            axios.interceptors.response.eject(interceptorId);
        };
    }, [addMessage]);

    return null;
}
