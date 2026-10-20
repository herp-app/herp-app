import { useEffect, useState } from "react";
import { Manager } from "socket.io-client";
import { useLatest } from "../app/useLatest";
import { SessionEndedError, type IAccessGrant, type ISessionClient } from "../session/sessionClient";

/**
 * @file The phone's foreground sockets on `/events/<source>` (plan §5 "Messages", §2 "Events
 * sockets"). `useEventsManager` holds one socket.io connection to the server while the app is in
 * the foreground; every `useEventsSocket` adds a namespace on it, keeps that namespace's token
 * fresh and hands each `log` event to its listener. The phone never subscribes to the root
 * `/events`: the server sends a namespace only the events its guard lets this user see.
 */

/** The token goes to the socket this long before it would fall under the 30 s floor. */
const TOKEN_PUSH_LEAD_MS = 25_000;
const MIN_TOKEN_PUSH_DELAY_MS = 5_000;
const TOKEN_RETRY_MS = 15_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

/**
 * One connection for all events namespaces while `enabled` (the app in the foreground);
 * undefined while disabled. A new manager per enabled phase: socket.io caches a namespace socket
 * per manager, and a cached socket would keep the auth callback of a closed subscription. The
 * manager connects with its first namespace and closes itself once the last one disconnects,
 * which every `useEventsSocket` does when the manager goes away.
 */
export function useEventsManager(origin: string, enabled: boolean): Manager | undefined {
    const [manager, setManager] = useState<Manager | undefined>(undefined);

    useEffect(() => {
        if (!enabled) return undefined;
        setManager(new Manager(origin, {
            autoConnect: false,
            transports: ["websocket"],
            reconnectionDelay: RECONNECT_MIN_MS,
            reconnectionDelayMax: RECONNECT_MAX_MS,
        }));
        return () => setManager(undefined);
    }, [enabled, origin]);

    return manager;
}

/**
 * Subscribes `/events/<source>` on the manager and calls `onLog` with each raw `log` event
 * (untrusted: the caller parses it). `/events` delivers per event, so the socket stays useful
 * across token changes: every new token goes out via `update_token`, and `unauthenticated`
 * refreshes and resends. It reconnects after a server disconnect; without a manager it is closed.
 */
export function useEventsSocket(
    manager: Manager | undefined,
    client: ISessionClient,
    source: string,
    onLog: (raw: unknown) => void,
): void {
    const onLogRef = useLatest(onLog);

    useEffect(() => {
        if (!manager) return undefined;
        let closed = false;
        let lastToken: string | undefined;
        let tokenTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
        let reconnectDelay = RECONNECT_MIN_MS;

        const schedulePush = (grant: IAccessGrant) => {
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            const delay = Math.max(MIN_TOKEN_PUSH_DELAY_MS, grant.expiresIn * 1000 - TOKEN_PUSH_LEAD_MS);
            tokenTimer = setTimeout(pushFreshToken, delay);
        };

        const accept = (grant: IAccessGrant) => {
            lastToken = grant.token;
            schedulePush(grant);
        };

        const retryLater = (error: unknown) => {
            if (closed || error instanceof SessionEndedError) return;
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            tokenTimer = setTimeout(pushFreshToken, TOKEN_RETRY_MS);
        };

        // socket.io keeps one socket per namespace and manager, so a re-run of this effect on the
        // same manager gets the old socket back: the auth callback and the listeners are this
        // run's own, set here and removed again on cleanup.
        const socket = manager.socket(`/events/${source}`);
        socket.auth = (callback: (data: { token: string }) => void) => {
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
        };

        const send = (grant: IAccessGrant) => {
            if (closed) return;
            const changed = grant.token !== lastToken;
            accept(grant);
            if (changed && socket.connected) socket.emit("update_token", grant.token);
        };

        function pushFreshToken() {
            tokenTimer = undefined;
            if (closed) return;
            client.getAccessToken().then(send, retryLater);
        }

        const onUnauthenticated = () => {
            client.refreshAccessToken(lastToken).then((grant) => {
                if (closed) return;
                accept(grant);
                if (socket.connected) socket.emit("update_token", grant.token);
            }, retryLater);
        };

        const onEvent = (raw: unknown) => {
            if (!closed) onLogRef.current(raw);
        };

        const onConnect = () => {
            reconnectDelay = RECONNECT_MIN_MS;
        };

        const onDisconnect = (reason: string) => {
            // socket.io reconnects by itself except after a server-side disconnect.
            if (closed || reason !== "io server disconnect") return;
            if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
                reconnectTimer = undefined;
                if (!closed) socket.connect();
            }, reconnectDelay);
            reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
        };

        socket.on("unauthenticated", onUnauthenticated);
        socket.on("log", onEvent);
        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);
        socket.connect();

        return () => {
            closed = true;
            if (tokenTimer !== undefined) clearTimeout(tokenTimer);
            if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
            socket.off("unauthenticated", onUnauthenticated);
            socket.off("log", onEvent);
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
            socket.disconnect();
        };
    }, [client, manager, onLogRef, source]);
}
