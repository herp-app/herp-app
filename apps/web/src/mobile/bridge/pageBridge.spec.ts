import type { MobilePageMessage, MobileShellMessage } from "herp-types";
import { describe, it, expect, vi, afterEach } from "vitest";
import { parseMobilePageMessage } from "herp-types/utils";
import type { BridgeHost } from "./pageBridge";
import { createPageBridge, TOKEN_REQUEST_TIMEOUT_MS } from "./pageBridge";

/**
 * @file Unit tests of the page bridge: strict message parsing, `init` accepted once, nonce on
 * every message, token request timeout and single flight, shell events (task bar included) of the
 * own session only, a non-reassignable global.
 */

const SESSION = "0123456789abcdef0123456789abcdef";
const TASK = "WorkflowTask.65f000000000000000000001";

type TestHost = BridgeHost & { sent: MobilePageMessage[] };

function createHost(): TestHost {
    const sent: MobilePageMessage[] = [];
    return {
        sent,
        ReactNativeWebView: {
            postMessage: (raw: string) => {
                const message = parseMobilePageMessage(raw);
                if (!message) throw new Error(`page sent an invalid message: ${raw}`);
                sent.push(message);
            },
        },
    };
}

function receive(host: BridgeHost, message: MobileShellMessage | Record<string, unknown> | string): void {
    const bridge = host.herpMobileBridge;
    if (!bridge) throw new Error("bridge not installed");
    bridge.receive(typeof message === "string" ? message : JSON.stringify(message));
}

function init(overrides: Partial<Extract<MobileShellMessage, { type: "init" }>> = {}): MobileShellMessage {
    return {
        v: 1,
        type: "init",
        session: SESSION,
        token: "token-1",
        expiresIn: 150,
        screen: { kind: "task", taskHid: TASK },
        features: [],
        ...overrides,
    };
}

function lastSent(host: TestHost): MobilePageMessage {
    const message = host.sent[host.sent.length - 1];
    if (!message) throw new Error("nothing sent");
    return message;
}

afterEach(() => {
    vi.useRealTimers();
});

describe("createPageBridge", () => {
    it("accepts the first valid init only", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });

        receive(host, { v: 1, type: "init", session: SESSION }); // invalid: no token, screen, features
        receive(host, init());
        receive(host, init({ session: "ffffffffffffffffffffffffffffffff", token: "token-2" }));

        const first = await bridge.init;
        expect(first.token).toBe("token-1");
        expect(first.session).toBe(SESSION);

        // The second init did not replace the session: messages stay bound to the first one.
        bridge.post({ type: "close" });
        expect(lastSent(host)).toEqual({ v: 1, type: "close", session: SESSION });
    });

    it("attaches the session nonce to every message after init and sends none before it", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });

        expect(bridge.post({ type: "ready", screens: ["task", "display"], features: [] })).toBe(true);
        expect(lastSent(host)).toEqual({ v: 1, type: "ready", screens: ["task", "display"], features: [] });
        expect(bridge.post({ type: "loaded", title: "Too early" })).toBe(false);
        expect(host.sent).toHaveLength(1);

        receive(host, init());
        await bridge.init;

        expect(bridge.post({ type: "loaded", title: "Check order" })).toBe(true);
        expect(lastSent(host)).toEqual({ v: 1, type: "loaded", session: SESSION, title: "Check order" });
        bridge.post({ type: "submitted", taskHid: TASK, button: "submit" });
        expect(lastSent(host)).toEqual({ v: 1, type: "submitted", session: SESSION, taskHid: TASK, button: "submit" });
        bridge.post({ type: "error", code: "reloadRequired" });
        expect(lastSent(host)).toEqual({ v: 1, type: "error", session: SESSION, code: "reloadRequired" });
    });

    it("refuses outgoing messages the contract refuses", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        receive(host, init());
        await bridge.init;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        expect(bridge.post({ type: "openExternal", url: "javascript:alert(1)" })).toBe(false);
        expect(bridge.post({ type: "openExternal", url: "https://example.com/" })).toBe(true);
        expect(host.sent.map((message) => message.type)).toEqual(["openExternal"]);
        warn.mockRestore();
    });

    it("returns false without a shell to post to", async () => {
        const host: BridgeHost = {};
        const bridge = createPageBridge({ host });
        expect(bridge.post({ type: "ready", screens: [], features: [] })).toBe(false);
    });

    it("hands out a token for the matching request id only, single-flight", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        receive(host, init());
        await bridge.init;

        const first = bridge.requestToken();
        const second = bridge.requestToken();
        expect(second).toBe(first);
        const request = lastSent(host);
        if (request.type !== "requestToken") throw new Error("expected requestToken");
        expect(host.sent.filter((message) => message.type === "requestToken")).toHaveLength(1);

        // Wrong request id and foreign session are ignored.
        receive(host, { v: 1, type: "token", session: SESSION, requestId: "other", token: "nope", expiresIn: 100 });
        receive(host, { v: 1, type: "token", session: "ffffffffffffffffffffffffffffffff", requestId: request.requestId, token: "nope", expiresIn: 100 });
        receive(host, { v: 1, type: "token", session: SESSION, requestId: request.requestId, token: "token-2", expiresIn: 170 });

        await expect(first).resolves.toEqual({ token: "token-2", expiresIn: 170 });

        // The next request is a new one.
        void bridge.requestToken();
        const next = lastSent(host);
        expect(next.type).toBe("requestToken");
        expect(next).not.toEqual(request);
    });

    it("resolves undefined on tokenUnavailable", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        receive(host, init());
        await bridge.init;

        const pending = bridge.requestToken();
        const request = lastSent(host);
        if (request.type !== "requestToken") throw new Error("expected requestToken");
        receive(host, { v: 1, type: "tokenUnavailable", session: SESSION, requestId: request.requestId, reason: "offline" });
        await expect(pending).resolves.toBeUndefined();
    });

    it("resolves undefined when the shell does not answer in time, and ignores a late answer", async () => {
        vi.useFakeTimers();
        const host = createHost();
        const bridge = createPageBridge({ host });
        receive(host, init());
        await bridge.init;

        const pending = bridge.requestToken();
        const request = lastSent(host);
        if (request.type !== "requestToken") throw new Error("expected requestToken");

        vi.advanceTimersByTime(TOKEN_REQUEST_TIMEOUT_MS - 1);
        let settled = false;
        void pending.then(() => { settled = true; });
        await Promise.resolve();
        expect(settled).toBe(false);

        vi.advanceTimersByTime(1);
        await expect(pending).resolves.toBeUndefined();

        receive(host, { v: 1, type: "token", session: SESSION, requestId: request.requestId, token: "late", expiresIn: 100 });
        // A new request goes out again instead of reusing the timed-out one.
        void bridge.requestToken();
        expect(host.sent.filter((message) => message.type === "requestToken")).toHaveLength(2);
    });

    it("resolves a token request undefined before init", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        await expect(bridge.requestToken()).resolves.toBeUndefined();
        expect(host.sent).toHaveLength(0);
    });

    it("delivers resume and back of the own session to subscribers", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        const events: string[] = [];
        const unsubscribe = bridge.subscribe((event) => events.push(event.type));

        receive(host, { v: 1, type: "resume", session: SESSION }); // before init
        receive(host, init());
        await bridge.init;
        receive(host, { v: 1, type: "resume", session: SESSION });
        receive(host, { v: 1, type: "back", session: "ffffffffffffffffffffffffffffffff" });
        receive(host, { v: 1, type: "back", session: SESSION });
        receive(host, "not json");
        unsubscribe();
        receive(host, { v: 1, type: "resume", session: SESSION });

        expect(events).toEqual(["resume", "back"]);
    });

    it("delivers the task bar's pressButton and viewport of the own session to subscribers", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        const events: MobileShellMessage[] = [];
        bridge.subscribe((event) => events.push(event));

        receive(host, { v: 1, type: "pressButton", session: SESSION, key: "submit" }); // before init
        receive(host, init());
        await bridge.init;
        receive(host, { v: 1, type: "pressButton", session: "ffffffffffffffffffffffffffffffff", key: "submit" });
        receive(host, { v: 1, type: "pressButton", session: SESSION, key: "" }); // invalid key
        receive(host, { v: 1, type: "viewport", session: SESSION, bottomInset: -1 }); // invalid inset
        receive(host, { v: 1, type: "pressButton", session: SESSION, key: "later" });
        receive(host, { v: 1, type: "viewport", session: SESSION, bottomInset: 132 });

        expect(events).toEqual([
            { v: 1, type: "pressButton", session: SESSION, key: "later" },
            { v: 1, type: "viewport", session: SESSION, bottomInset: 132 },
        ]);
    });

    it("posts the task buttons with the session and refuses a list the contract does not accept", async () => {
        const host = createHost();
        const bridge = createPageBridge({ host });
        receive(host, init());
        await bridge.init;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        expect(bridge.post({ type: "taskButtons", buttons: [{ key: "submit", label: "Save", primary: true }], busy: true })).toBe(true);
        expect(lastSent(host)).toEqual({ v: 1, type: "taskButtons", session: SESSION, buttons: [{ key: "submit", label: "Save", primary: true }], busy: true });

        const sent = host.sent.length;
        expect(bridge.post({ type: "taskButtons", buttons: [{ key: "a", label: "A" }, { key: "a", label: "B" }], busy: false })).toBe(false);
        expect(host.sent).toHaveLength(sent);
        warn.mockRestore();
    });

    it("installs a global that cannot be reassigned, redefined or installed twice", () => {
        const host = createHost();
        createPageBridge({ host });
        const installed = host.herpMobileBridge;
        expect(installed).toBeDefined();
        expect(Object.isFrozen(installed)).toBe(true);

        expect(() => Reflect.set(host, "herpMobileBridge", { receive: () => undefined })).not.toThrow();
        expect(Reflect.set(host, "herpMobileBridge", { receive: () => undefined })).toBe(false);
        expect(host.herpMobileBridge).toBe(installed);
        expect(() => Object.defineProperty(host, "herpMobileBridge", { value: {} })).toThrow(TypeError);
        expect(Reflect.set(installed ?? {}, "receive", () => undefined)).toBe(false);
        expect(() => createPageBridge({ host })).toThrow(TypeError);
    });

    it("installs on window by default", () => {
        createPageBridge();
        const descriptor = Object.getOwnPropertyDescriptor(window, "herpMobileBridge");
        expect(descriptor?.writable).toBe(false);
        expect(descriptor?.configurable).toBe(false);
        expect(typeof window.herpMobileBridge?.receive).toBe("function");
    });
});
