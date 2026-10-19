import type { IWorkflowMessageSignal } from "herp-types";
import { useEffect } from "react";
import { io } from "socket.io-client";
import { useLatest } from "../app/useLatest";
import { SessionEndedError, type IAccessGrant, type ISessionClient } from "../session/sessionClient";
import { parseWorkflowMessageEvent, WORKFLOW_MESSAGE_SOURCE } from "./messageSignal";

/**
 * @file React hook that keeps a foreground socket on `/events/workflowMessage`, keeps its token fresh
 * and hands each signal parsed by messageSignal to the caller as an in-app banner.
 */

/** The token goes to the socket this long before it would fall under the 30 s floor. */
const TOKEN_PUSH_LEAD_MS = 25_000;
const MIN_TOKEN_PUSH_DELAY_MS = 5_000;
const TOKEN_RETRY_MS = 15_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

/**
 * Show-message signals as in-app banners (plan §5 "Messages"): a foreground-only socket on
 * `/events/workflowMessage`. `/events` delivers per event, so the socket stays useful across token
 * changes: every new token goes out via `update_token`, and `unauthenticated` refreshes and
 * resends. It reconnects after a server disconnect and closes while `enabled` is false.
 */
export function useWorkflowMessages(
    client: ISessionClient,
    origin: string,
    enabled: boolean,
    onMessage: (signal: IWorkflowMessageSignal) => void,
): void {
    const onMessageRef = useLatest(onMessage);

    useEffect(() => {
        if (!enabled) return undefined;
        let closed = false;
        let lastToken: string | undefined;
        let tokenTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectDelay = RECONNECT_MIN_MS;

        const socket = io(`${origin}/events/${WORKFLOW_MESSAGE_SOURCE}`, {
            transports: ["websocket"],
            forceNew: true,
            reconnectionDelay: RECONNECT_MIN_MS,
            reconnectionDelayMax: RECONNECT_MAX_MS,
            auth: (callback: (data: { token: string }) => void) => {
                client.getAccessToken().then((grant) => {
                    if (closed) return;
                    accept(grant);
                    callback({ token: grant.token });
                }, (error: unknown) => {
                    // Offline: the handshake goes out with the last (or no) token. The server answers a
                    // stale token with `unauthenticated` but stays silent on an empty one, so a later
                    // `update_token` is scheduled either way.
                    retryLater(error);
                    callback({ token: lastToken ?? "" });
                });
            },
        });

        const schedulePush = (grant: IAccessGrant) => {
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            const delay = Math.max(MIN_TOKEN_PUSH_DELAY_MS, grant.expiresIn * 1000 - TOKEN_PUSH_LEAD_MS);
            tokenTimer = setTimeout(pushFreshToken, delay);
        };

        const accept = (grant: IAccessGrant) => {
            lastToken = grant.token;
            schedulePush(grant);
        };

        const send = (grant: IAccessGrant) => {
            if (closed) return;
            const changed = grant.token !== lastToken;
            accept(grant);
            if (changed && socket.connected) socket.emit("update_token", grant.token);
        };

        const retryLater = (error: unknown) => {
            if (closed || error instanceof SessionEndedError) return;
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            tokenTimer = setTimeout(pushFreshToken, TOKEN_RETRY_MS);
        };

        function pushFreshToken() {
            tokenTimer = undefined;
            if (closed) return;
            client.getAccessToken().then(send, retryLater);
        }

        socket.on("unauthenticated", () => {
            client.refreshAccessToken(lastToken).then((grant) => {
                if (closed) return;
                accept(grant);
                if (socket.connected) socket.emit("update_token", grant.token);
            }, retryLater);
        });

        socket.on("log", (raw: unknown) => {
            const signal = parseWorkflowMessageEvent(raw);
            if (signal) onMessageRef.current(signal);
        });

        socket.on("connect", () => {
            reconnectDelay = RECONNECT_MIN_MS;
        });

        socket.on("disconnect", (reason) => {
            // socket.io reconnects by itself except after a server-side disconnect.
            if (closed || reason !== "io server disconnect") return;
            if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
                reconnectTimer = undefined;
                if (!closed) socket.connect();
            }, reconnectDelay);
            reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
        });

        return () => {
            closed = true;
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
            socket.disconnect();
        };
    }, [client, enabled, onMessageRef, origin]);
}
