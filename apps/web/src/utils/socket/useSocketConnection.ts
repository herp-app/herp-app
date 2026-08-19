import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { refreshToken, getAccessToken } from "../tokenManager";

type EmitArgs = [event: string, ...args: any[]];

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


let defaultSocket: Socket = manager.socket("/");
let socketStates: Map<string, Socket> = new Map();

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
                const connection = manager.socket(namespace, {
                    auth: {
                        token: getAccessToken(),
                    }
                });
                socketStates.set(namespace, connection);
            }
        }
        const s = socketStates.get(namespace) ?? defaultSocket;
        if (!s.connected) {
            // Re-bind the current token before every connect. The manager caches
            // sockets per namespace, so a socket created in an earlier session
            // would otherwise reconnect with the previous user's token.
            s.auth = { token: getAccessToken() };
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

        const handleUnauthenticated = async (ev: any) => {
            if (Array.isArray(ev) && ev.length > 0) {
                messagesToResend.current.push(ev as EmitArgs);
            }
            
            if (!performUpdateToken.current) {
                performUpdateToken.current = true;
                const token = await refreshToken();
                socket.emit("update_token", token);
                socket.auth = {token: token};
                performUpdateToken.current = false;
                resendQueue();
            }
        }

        socket.on("connect", handleConnection);
        socket.on("unauthenticated", handleUnauthenticated);
        
        return () => {
            socket.off("connect", handleConnection);
            socket.off("unauthenticated", handleUnauthenticated);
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
        if (!socket.connected) {
            socket.connect();
        }

        if (performUpdateToken.current) {
            messagesToResend.current.push([ev, args]);
            return;
        }
        socket.emit(ev, ...args);
    }, [socket]);

    return [socket, emit];
}

