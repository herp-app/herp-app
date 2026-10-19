import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

type Listener = (...args: unknown[]) => void;
type AuthCallback = (cb: (data: object) => void) => void;

const h = vi.hoisted(() => {
    class FakeSocket {
        connected = false;
        active = false;
        connectCalls = 0;
        emitted: unknown[][] = [];
        private listeners = new Map<string, Set<Listener>>();

        constructor(public nsp: string, public auth: AuthCallback | undefined) {}

        connect() {
            this.connectCalls++;
            this.active = true;
            return this;
        }
        disconnect() {
            this.active = false;
            this.connected = false;
            return this;
        }
        emit(...args: unknown[]) {
            this.emitted.push(args);
            return this;
        }
        on(event: string, listener: Listener) {
            if (!this.listeners.has(event)) this.listeners.set(event, new Set());
            this.listeners.get(event)?.add(listener);
            return this;
        }
        off(event: string, listener: Listener) {
            this.listeners.get(event)?.delete(listener);
            return this;
        }
        trigger(event: string, ...args: unknown[]) {
            for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
        }
        /** The server acknowledged CONNECT. */
        serverConnect() {
            this.connected = true;
            this.active = true;
            this.trigger("connect");
        }
        /** "io server disconnect": socket.io-client destroys the socket's subscriptions. */
        serverDisconnect() {
            this.connected = false;
            this.active = false;
            this.trigger("disconnect", "io server disconnect");
        }
        emittedEvent(event: string) {
            return this.emitted.filter(([name]) => name === event);
        }
    }

    const sockets = new Map<string, FakeSocket>();
    const engine = { readyState: "open", close: vi.fn() };

    class FakeManager {
        engine = engine;
        socket(nsp: string, opts?: { auth?: AuthCallback }) {
            let socket = sockets.get(nsp);
            if (!socket) {
                socket = new FakeSocket(nsp, opts?.auth);
                sockets.set(nsp, socket);
            }
            return socket;
        }
    }

    const tokenListeners: ((token: string) => void)[] = [];
    return {
        FakeSocket,
        FakeManager,
        sockets,
        engine,
        tokenListeners,
        getAccessToken: vi.fn<() => string>(() => "current"),
        getFreshAccessToken: vi.fn<() => Promise<string | undefined>>(async () => "fresh"),
    };
});

vi.mock("socket.io-client", () => ({ Manager: h.FakeManager, Socket: h.FakeSocket }));
vi.mock("../tokenManager", () => ({
    getAccessToken: h.getAccessToken,
    getFreshAccessToken: h.getFreshAccessToken,
    onTokenRefreshListener: (callback: (token: string) => void) => { h.tokenListeners.push(callback); },
}));

import useSocketConnection, { reconnectSockets } from "./useSocketConnection";

/**
 * @file Unit tests of useSocketConnection with a mocked socket.io client: callback auth with
 * fallback, token push to connected sockets, reconnect of mounted sockets after a server
 * disconnect, `reconnectSockets`, the unauthenticated/resend flow and the pre-connect queue.
 */

function socketFor(nsp: string) {
    const socket = h.sockets.get(nsp);
    if (!socket) throw new Error(`no socket for ${nsp}`);
    return socket;
}

function changeToken(token: string) {
    h.getAccessToken.mockReturnValue(token);
    for (const listener of h.tokenListeners) listener(token);
}

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

function authOf(nsp: string): Promise<object> {
    const auth = socketFor(nsp).auth;
    if (!auth) throw new Error("no auth callback");
    return new Promise(resolve => auth(resolve));
}

beforeEach(() => {
    h.getAccessToken.mockReset().mockReturnValue("current");
    h.getFreshAccessToken.mockReset().mockResolvedValue("fresh");
    h.engine.readyState = "open";
    h.engine.close.mockReset();
});

describe("useSocketConnection", () => {
    it("authenticates through a callback with a fresh token", async () => {
        renderHook(() => useSocketConnection("/auth-fresh"));

        await expect(authOf("/auth-fresh")).resolves.toEqual({ token: "fresh" });
        await expect(authOf("/")).resolves.toEqual({ token: "fresh" });
    });

    it("falls back to the current token so CONNECT is always sent", async () => {
        renderHook(() => useSocketConnection("/auth-fallback"));

        h.getFreshAccessToken.mockResolvedValueOnce(undefined);
        await expect(authOf("/auth-fallback")).resolves.toEqual({ token: "current" });

        h.getFreshAccessToken.mockRejectedValueOnce(new Error("refresh failed"));
        await expect(authOf("/auth-fallback")).resolves.toEqual({ token: "current" });
    });

    it("never overwrites socket.auth", async () => {
        const { result } = renderHook(() => useSocketConnection("/auth-kept"));
        const socket = socketFor("/auth-kept");
        const auth = socket.auth;
        socket.serverConnect();

        socket.trigger("unauthenticated", ["save", 1]);
        await flush();
        result.current[1]("save", 2);

        expect(socket.auth).toBe(auth);
    });

    it("pushes a token change to connected sockets once per socket", () => {
        renderHook(() => useSocketConnection("/push"));
        renderHook(() => useSocketConnection("/push"));
        const socket = socketFor("/push");
        socket.serverConnect();

        changeToken("rotated");

        expect(socket.emittedEvent("update_token")).toEqual([["update_token", "rotated"]]);
    });

    it("reconnects a mounted socket after a server disconnect on the token signal, but not an unmounted one", () => {
        renderHook(() => useSocketConnection("/mounted"));
        const gone = renderHook(() => useSocketConnection("/unmounted"));
        gone.unmount();
        const mounted = socketFor("/mounted");
        const unmounted = socketFor("/unmounted");
        mounted.serverConnect();
        unmounted.serverConnect();
        mounted.serverDisconnect();
        unmounted.serverDisconnect();
        const mountedConnects = mounted.connectCalls;
        const unmountedConnects = unmounted.connectCalls;

        changeToken("next");

        expect(mounted.connectCalls).toBe(mountedConnects + 1);
        expect(unmounted.connectCalls).toBe(unmountedConnects);
        expect(mounted.emittedEvent("update_token")).toEqual([]);
    });

    it("leaves an active, reconnecting socket to socket.io", () => {
        renderHook(() => useSocketConnection("/reconnecting"));
        const socket = socketFor("/reconnecting");
        socket.serverConnect();
        socket.connected = false; // transport closed, socket.io reconnects by itself
        const connects = socket.connectCalls;

        changeToken("next");

        expect(socket.connectCalls).toBe(connects);
        expect(socket.emittedEvent("update_token")).toEqual([]);
    });

    it("reconnectSockets closes an open engine and reconnects dropped mounted sockets", () => {
        renderHook(() => useSocketConnection("/resume"));
        const socket = socketFor("/resume");
        socket.serverConnect();
        socket.serverDisconnect();
        const connects = socket.connectCalls;

        reconnectSockets();

        expect(h.engine.close).toHaveBeenCalledTimes(1);
        expect(socket.connectCalls).toBe(connects + 1);

        h.engine.readyState = "closed";
        reconnectSockets();
        expect(h.engine.close).toHaveBeenCalledTimes(1);
    });

    it("never emits update_token(undefined) and keeps the queue until a token exists", async () => {
        renderHook(() => useSocketConnection("/no-token"));
        const socket = socketFor("/no-token");
        socket.serverConnect();
        h.getFreshAccessToken.mockResolvedValueOnce(undefined);

        socket.trigger("unauthenticated", ["save", { a: 1 }]);
        await flush();

        expect(socket.emittedEvent("update_token")).toEqual([]);
        expect(socket.emittedEvent("save")).toEqual([]);

        // The next token change delivers the token and the queued event.
        changeToken("late");
        expect(socket.emittedEvent("update_token")).toEqual([["update_token", "late"]]);
        expect(socket.emittedEvent("save")).toEqual([["save", { a: 1 }]]);
    });

    it("answers unauthenticated with update_token and resends the rejected event", async () => {
        renderHook(() => useSocketConnection("/unauth"));
        const socket = socketFor("/unauth");
        socket.serverConnect();
        h.getFreshAccessToken.mockResolvedValueOnce("renewed");

        socket.trigger("unauthenticated", ["save", 1, "two"]);
        socket.trigger("unauthenticated", []);
        await flush();

        expect(socket.emitted).toEqual([["update_token", "renewed"], ["save", 1, "two"]]);
        expect(h.getFreshAccessToken).toHaveBeenCalledTimes(1);
    });

    it("resends events queued before the connect with their original arguments", () => {
        const { result } = renderHook(() => useSocketConnection("/queue"));
        const socket = socketFor("/queue");

        result.current[1]("document-default", { a: 1 }, "x");
        expect(socket.emitted).toEqual([]);

        socket.serverConnect();
        expect(socket.emitted).toEqual([["document-default", { a: 1 }, "x"]]);
    });

    it("does not connect an active socket a second time", () => {
        const { result } = renderHook(() => useSocketConnection("/active"));
        const socket = socketFor("/active");
        expect(socket.connectCalls).toBe(1);

        result.current[1]("ping");

        expect(socket.connectCalls).toBe(1);
    });

    it("opens no socket for a null namespace", () => {
        const before = h.sockets.size;
        const { result } = renderHook(() => useSocketConnection(null));

        expect(result.current[0]).toBeNull();
        expect(h.sockets.size).toBe(before);
    });
});
