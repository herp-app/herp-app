import type { Manager, Socket } from "socket.io-client";

/**
 * TEMPORARY realtime diagnostics — remove once the production "no WebSocket at all" bug is closed.
 *
 * The socket layer swallows every connection failure, so a client that never opens a WebSocket is
 * indistinguishable from one that was never asked to. This makes the whole chain observable in the
 * browser console: whether a WebSocket is handed to the browser at all, what the Manager/Engine
 * does, and which socket is asked to connect by whom.
 */

const PREFIX = "[socket]";

/** Socket.IO decorates connection errors with transport-level context. */
interface ConnectionError extends Error {
    description?: unknown;
    context?: unknown;
    data?: unknown;
}

export function socketLog(message: string, details?: Record<string, unknown>): void {
    if (details) {
        console.info(`${PREFIX} ${message}`, details);
    } else {
        console.info(`${PREFIX} ${message}`);
    }
}

export function describeError(error: unknown): Record<string, unknown> {
    if (!(error instanceof Error)) {
        return { error: String(error) };
    }
    const details = error as ConnectionError;
    return {
        name: details.name,
        message: details.message,
        // `description` carries the raw transport error (e.g. the failed XHR / WebSocket event),
        // `context` the XHR when the handshake was answered with an HTTP error.
        description: details.description,
        context: details.context,
        data: details.data,
    };
}

/** Name of the transport the engine currently runs on ("websocket" / "polling"), if connected. */
function transportName(manager: Manager): string | undefined {
    const engine = (manager as { engine?: { transport?: { name?: string } } }).engine;
    return engine?.transport?.name;
}

interface ProbedWindow extends Window {
    __herpWebSocketProbeInstalled?: boolean;
}

/**
 * Wraps `window.WebSocket` so every construction is visible — including one that throws before a
 * request is ever made (mixed content, CSP `connect-src`), which is exactly the case that leaves
 * the DevTools WS tab empty. Must run before any socket code; idempotent.
 */
export function installWebSocketProbe(): void {
    if (typeof window === "undefined") {
        return;
    }
    const probedWindow = window as ProbedWindow;
    if (probedWindow.__herpWebSocketProbeInstalled) {
        return;
    }
    probedWindow.__herpWebSocketProbeInstalled = true;

    const OriginalWebSocket = window.WebSocket;

    function ProbedWebSocket(...args: ConstructorParameters<typeof WebSocket>): WebSocket {
        const url = String(args[0]);
        socketLog("WebSocket constructed", { url, protocol: window.location.protocol });
        try {
            const instance = new OriginalWebSocket(...args);
            instance.addEventListener("open", () => socketLog("WebSocket open", { url }));
            instance.addEventListener("error", () => socketLog("WebSocket error event", { url, readyState: instance.readyState }));
            instance.addEventListener("close", event => socketLog("WebSocket close", {
                url,
                code: event.code,
                reason: event.reason,
                wasClean: event.wasClean,
            }));
            return instance;
        } catch (error) {
            socketLog("WebSocket constructor threw — the browser refused it before any request (mixed content / CSP?)", describeError(error));
            throw error;
        }
    }

    ProbedWebSocket.prototype = OriginalWebSocket.prototype;
    Object.assign(ProbedWebSocket, {
        CONNECTING: OriginalWebSocket.CONNECTING,
        OPEN: OriginalWebSocket.OPEN,
        CLOSING: OriginalWebSocket.CLOSING,
        CLOSED: OriginalWebSocket.CLOSED,
    });
    window.WebSocket = ProbedWebSocket as unknown as typeof WebSocket;

    socketLog("WebSocket probe installed", { href: window.location.href });
}

/** Manager-level lifecycle: the engine, its transport and the reconnect loop. */
export function installManagerDiagnostics(manager: Manager, uri: string): void {
    socketLog("manager created", { uri, origin: typeof window !== "undefined" ? window.location.origin : undefined });

    manager.on("open", () => socketLog("manager open", { transport: transportName(manager) }));
    manager.on("close", (reason: string) => socketLog("manager close", { reason, transport: transportName(manager) }));
    manager.on("error", (error: Error) => socketLog("manager error", describeError(error)));
    manager.on("reconnect_attempt", (attempt: number) => socketLog("manager reconnect_attempt", { attempt }));
    manager.on("reconnect_error", (error: Error) => socketLog("manager reconnect_error", describeError(error)));
    manager.on("reconnect_failed", () => socketLog("manager reconnect_failed"));
    manager.on("reconnect", (attempt: number) => socketLog("manager reconnect", { attempt }));
}

/** Per-namespace socket lifecycle. Idempotent — sockets are shared across consumers. */
export function installSocketDiagnostics(socket: Socket, namespace: string, manager: Manager): void {
    const marked = socket as Socket & { __herpDiagnosticsInstalled?: boolean };
    if (marked.__herpDiagnosticsInstalled) {
        return;
    }
    marked.__herpDiagnosticsInstalled = true;

    socket.on("connect", () => socketLog("socket connect", { namespace, id: socket.id, transport: transportName(manager) }));
    socket.on("connect_error", (error: Error) => socketLog("socket connect_error", { namespace, ...describeError(error) }));
    socket.on("disconnect", (reason: Socket.DisconnectReason) => socketLog("socket disconnect", { namespace, reason }));
}

/** Handle for poking the live realtime layer from the production console. */
export interface RealtimeDebugHandle {
    manager: Manager;
    defaultSocket: Socket;
    socketStates: Map<string, Socket>;
}

/**
 * Publishes the realtime internals as `window.__herpRealtime` so a production session can be
 * inspected without a rebuild: `__herpRealtime.defaultSocket.connected`, `__herpRealtime.manager.engine`,
 * `__herpRealtime.defaultSocket.connect()`.
 */
export function exposeRealtimeDebugHandle(handle: RealtimeDebugHandle): void {
    if (typeof window === "undefined") {
        return;
    }
    (window as Window & { __herpRealtime?: RealtimeDebugHandle }).__herpRealtime = handle;
}
