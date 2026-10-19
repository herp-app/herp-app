import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { getAccessToken, getFreshAccessToken, onTokenRefreshListener } from "../tokenManager";

/**
 * @file Shared socket.io manager and the `useSocketConnection` hook: one socket per namespace,
 * authenticated through a callback with a fresh access token, told about every new token
 * (`update_token`), reconnected after a server disconnect while a component still uses it, and
 * `reconnectSockets()` for a page that comes back from the background. Events emitted before the
 * connect are queued and resent with their original arguments.
 */

type EmitArgs = [event: string, ...args: unknown[]];

function isEmitArgs(value: unknown): value is EmitArgs {
    return Array.isArray(value) && value.length > 0 && typeof value[0] === "string";
}

interface SocketConnectionOptions {
    disconnectOnUnmount?: boolean; // This option is off by default cause some multiple renderings cause lot of disconnection. But is needed in FormCollaboration to track leaving collaborators.
}

/**
 * Absolute origin for the Manager.
 *
 * `new Manager(uri)` — unlike `io(uri)` — performs NO url normalisation: a relative uri such as "/"
 * is handed to engine.io unparsed, where `parse("/")` yields an empty protocol and therefore sets
 * `opts.secure = false` explicitly. Because that is not null, engine.io's own
 * `location.protocol === "https:"` fallback never runs and the client connects to `ws://` — which
 * an https page blocks as mixed content ("this endpoint must be available over WSS"), leaving the
 * Manager to time out after 20s and flap the availability bar. Invisible in dev (http → ws:// is
 * correct), fatal in production. So resolve the uri against the page before the Manager sees it.
 */
function resolveSocketUri(uri: string): string {
    if (typeof window === "undefined") {
        return uri;
    }
    try {
        return new URL(uri, window.location.href).href;
    } catch {
        return uri;
    }
}

const socketUri = resolveSocketUri(Config.wss_uri);

// autoConnect:false — sockets only connect when a component actively uses
// useSocketConnection (which calls s.connect()). Otherwise import-time module
// load (e.g. via DataContextProvider in unauthenticated flows like /install)
// would silently open a socket and trigger refresh-token cascades on the server.
export const manager: Manager = new Manager(socketUri, {
    reconnectionDelayMax: 10000,
    autoConnect: false,
    // WebSocket ONLY — never XHR long-polling. Behind an HTTP/2 reverse proxy the polling
    // transport loses its session between requests (the poll after the handshake returns
    // "Session ID unknown"), so a polling fallback only produces an endless reconnect loop —
    // surfacing as the "Server is not available" bar even when the server is healthy. The
    // realtime layer therefore commits to WebSocket, which the proxy must pass through (h1.1
    // upgrade). Operators must expose the socket over a path that carries WebSocket; there is no
    // polling degradation to lean on.
    transports: ["websocket"],
});


/**
 * Auth for every socket, evaluated on each (re)connect: a fresh token when one can be had, the
 * current one otherwise — the callback always answers, so CONNECT is always sent. Evaluating it per
 * connect also keeps a socket cached from an earlier session from reconnecting as the previous user.
 */
function socketAuth(cb: (data: object) => void): void {
    getFreshAccessToken().then(
        token => cb({ token: token ?? getAccessToken() }),
        () => cb({ token: getAccessToken() }),
    );
}

const defaultSocket: Socket = manager.socket("/", { auth: socketAuth });
const socketStates: Map<string, Socket> = new Map();

/**
 * Sockets with a live consumer, each with the token-change callbacks of its mounted hooks. Only
 * these reconnect on a token change, so the room of an unmounted form stays closed.
 */
const mountedSockets: Map<Socket, Set<() => void>> = new Map();

/**
 * Token-change signal: a connected socket gets the new token (so the server's expiry check never
 * fires in the foreground), a socket the server dropped (`!active`) connects again.
 */
function signalTokenChange(): void {
    for (const [socket, consumers] of [...mountedSockets]) {
        if (socket.connected) {
            const token = getAccessToken();
            if (token) {
                socket.emit("update_token", token);
            }
            for (const consumer of [...consumers]) {
                consumer();
            }
        } else if (!socket.active) {
            socket.connect();
        }
    }
}

onTokenRefreshListener(() => signalTokenChange());

/**
 * Revives the realtime layer after a pause (mobile resume, laptop sleep): closes an open engine so
 * stale but active sockets reconnect at once, and reconnects mounted sockets the server dropped.
 * `socket.connect()` also reopens a manager that closed itself after its last socket left.
 */
export function reconnectSockets(): void {
    const engine = manager.engine;
    if (engine && engine.readyState === "open") {
        engine.close();
    }
    signalTokenChange();
}

/**
 * Tears down every open connection and forgets the cached sockets, so the next
 * consumer opens a fresh one authenticated as the current user. Called on session
 * reset: sockets live in module state and are authenticated server-side at connect
 * time, so a signed-out session would otherwise keep receiving the previous user's
 * pushes (notifications, context sync) on a still-open connection.
 */
export function resetSockets(): void {
    for (const socket of socketStates.values()) {
        socket.disconnect();
    }
    socketStates.clear();
    defaultSocket.disconnect();
}

// Overloads: a `null` namespace means "no connection" (hooks must run
// unconditionally, so conditional consumers pass null instead of skipping
// the hook) — only then may the returned socket be null.
export default function useSocketConnection(namespace?: string, options?: SocketConnectionOptions): [Socket, (ev: string, ...args: unknown[]) => void];
export default function useSocketConnection(namespace: string | null, options?: SocketConnectionOptions): [Socket | null, (ev: string, ...args: unknown[]) => void];
export default function useSocketConnection(namespace: string | null = "/", options?: SocketConnectionOptions): [Socket | null, (ev: string, ...args: unknown[]) => void] {
    const messagesToResend = useRef<EmitArgs[]>([]);
    const performUpdateToken = useRef(true);

    const socket = useMemo(() => {
        if (namespace === null) {
            // Disabled consumer: no socket is created OR connected — the
            // default "/" socket must not silently open as a side effect.
            return null;
        }
        if (namespace && namespace !== "/") {
            if (!socketStates.has(namespace)) {
                const connection = manager.socket(namespace, { auth: socketAuth });
                socketStates.set(namespace, connection);
            }
        }
        const s = socketStates.get(namespace) ?? defaultSocket;
        // An active socket is connected or reconnects by itself; connecting it again would send
        // a second CONNECT. The auth callback binds the current user's token on every connect.
        if (!s.active) {
            s.connect();
        }
        return s;
    }, [namespace]);

    const resendQueue = useCallback(() => {
        if (!socket || !socket.connected) {
            return;
        }
        for (const message of messagesToResend.current) {
            socket.emit(...message);
        }
        messagesToResend.current = [];
    }, [socket]);


    useEffect(() => {
        if (!socket || namespace === null) {
            return;
        }
        const handleConnection = () => {
            performUpdateToken.current = false;
            resendQueue();
        };

        const handleUnauthenticated = async (ev: unknown) => {
            if (isEmitArgs(ev)) {
                messagesToResend.current.push(ev);
            }

            if (!performUpdateToken.current) {
                performUpdateToken.current = true;
                let token: string | undefined;
                try {
                    // Answers from memory when the token is still fresh.
                    token = await getFreshAccessToken();
                } finally {
                    performUpdateToken.current = false;
                }
                // Never update_token(undefined) — the server ends the connection on it. Without a
                // token the queue waits for the next token change or connect.
                if (token) {
                    socket.emit("update_token", token);
                    resendQueue();
                }
            }
        }

        // Called by the token-change signal after the socket got the new token.
        const handleTokenChange = () => {
            if (!performUpdateToken.current) {
                resendQueue();
            }
        };

        let consumers = mountedSockets.get(socket);
        if (!consumers) {
            consumers = new Set();
            mountedSockets.set(socket, consumers);
        }
        consumers.add(handleTokenChange);

        socket.on("connect", handleConnection);
        socket.on("unauthenticated", handleUnauthenticated);

        return () => {
            socket.off("connect", handleConnection);
            socket.off("unauthenticated", handleUnauthenticated);
            const mounted = mountedSockets.get(socket);
            mounted?.delete(handleTokenChange);
            if (mounted && mounted.size === 0) {
                mountedSockets.delete(socket);
            }
            if (options?.disconnectOnUnmount) {
                socket.disconnect();
                socketStates.delete(namespace);
            }
        }
    }, [socket, resendQueue, namespace, options?.disconnectOnUnmount]);
    

    const emit = useCallback((ev: string, ...args: unknown[]) => {
        if (!socket) {
            return;
        }
        if (!socket.active) {
            socket.connect();
        }

        if (performUpdateToken.current) {
            messagesToResend.current.push([ev, ...args]);
            return;
        }
        socket.emit(ev, ...args);
    }, [socket]);

    return [socket, emit];
}

