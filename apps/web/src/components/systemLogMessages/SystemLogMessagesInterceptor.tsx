import type { ISystemLogMessage } from 'herp-types';
import { useEffect } from 'react';
import axios from 'axios';
import { useSystemLogMessage } from './SystemLogMessagesContext';
import { randomId } from './utils';
import { t } from '../translation/Translation';
import { isQuietError } from '../../utils/quietStatuses';

/**
 * @file Axios response interceptor that turns server errors into system-log messages for the bar,
 * except for cancelled requests, 401s, 404s and answers the request declared quiet.
 */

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

                // Skip 404s: a missing record is a normal client condition (a dangling
                // reference to a deleted record), not a fault to announce. The requesting
                // component embeds the hint where the reference is shown (isNotFoundError).
                if (error?.response?.status === 404) {
                    return Promise.reject(error);
                }

                // Skip answers the request declared quiet (quietStatuses), e.g. the expected 403 of a
                // structure read a widget makes on the side: the widget degrades in place.
                if (isQuietError(error)) {
                    return Promise.reject(error);
                }

                const responseData = error?.response?.data;

                // Respect the backend's readableOnUi across all statuses (incl. 5xx): the server
                // decides whether an error should surface to the user. Genuine unexpected failures
                // still surface because the generic 500 handler marks them readableOnUi:true; an
                // endpoint can deliberately silence an expected condition with readableOnUi:false.
                const readableOnUi = responseData?.readableOnUi ?? true;
                const category = responseData?.category ?? "administration";
                // Translate once here (the bar renders raw). A ValidationError composes its
                // message from errorText + field path + schema name — only the errorText is
                // a reusable UI string; the composed text would land in untranslated per path.
                const errorText = typeof responseData?.errorText === "string" ? responseData.errorText : undefined;
                const path = Array.isArray(responseData?.path) ? responseData.path.join(".") : undefined;
                const message = category === "validation" && errorText
                    ? `${t(errorText)}${path ? ` [${path}]` : ""}`
                    : t(responseData?.message ?? error?.message ?? "An unknown error occurred");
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
