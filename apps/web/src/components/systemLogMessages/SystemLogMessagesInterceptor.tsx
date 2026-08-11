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

                // Respect the backend's readableOnUi across all statuses (incl. 5xx): the server
                // decides whether an error should surface to the user. Genuine unexpected failures
                // still surface because the generic 500 handler marks them readableOnUi:true; an
                // endpoint can deliberately silence an expected condition with readableOnUi:false.
                const readableOnUi = responseData?.readableOnUi ?? true;
                const message = responseData?.message ?? error?.message ?? "An unknown error occurred";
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
