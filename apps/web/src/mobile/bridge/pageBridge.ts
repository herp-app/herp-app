import type { MobilePageMessage, MobileShellMessage } from "herp-core";
import { parseMobilePageMessage, parseMobileShellMessage } from "herp-core";
import { randomUuid } from "herp-types/utils";
import type { AccessTokenGrant } from "../../utils/tokenManager";

/**
 * @file The page side of the shell bridge (contract `IMobileBridge` in herp-core): accepts the
 * shell's `init` once, stamps every outgoing message with the session nonce, requests tokens
 * single-flight with a timeout, and fans shell events (`resume`, `back`, the task bar's
 * `pressButton` and `viewport`) out to subscribers. The receive endpoint `window.herpMobileBridge`
 * is frozen and keeps token and nonce in closures.
 */

/** The shell's `init`: session nonce, first token, tenant and the screen to show. */
export type MobileInit = Extract<MobileShellMessage, { type: "init" }>;

/** Shell events the page reacts to after `init`. Subscribers switch on `type` — new event types
 *  may be added. */
export type MobileShellEvent = Extract<MobileShellMessage, { type: "resume" | "back" | "pressButton" | "viewport" }>;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A page message without the envelope: the bridge adds `v` and the session nonce. */
export type PageMessageBody = DistributiveOmit<MobilePageMessage, "v" | "session">;

/** Where the bridge lives: `window` in the page, a plain object in tests. */
export type BridgeHost = {
    ReactNativeWebView?: Window["ReactNativeWebView"];
    readonly herpMobileBridge?: Window["herpMobileBridge"];
};

export type PageBridge = {
    /** Resolves with the first valid `init`; every later `init` is ignored. */
    init: Promise<MobileInit>;
    /** Sends a message to the shell. False when it was not sent: no shell, no session yet (every
     *  message but `ready` and `error` needs one) or a body the contract refuses. */
    post: (message: PageMessageBody) => boolean;
    /** Asks the shell for a fresh token. Single-flight; resolves undefined on `tokenUnavailable`,
     *  without a session or shell, and after the timeout. Never rejects. */
    requestToken: () => Promise<AccessTokenGrant | undefined>;
    /** Listens for `resume`, `back`, `pressButton` and `viewport`. Returns the unsubscribe. */
    subscribe: (listener: (event: MobileShellEvent) => void) => () => void;
};

export type PageBridgeOptions = {
    /** Defaults to `window`. */
    host?: BridgeHost;
    /** How long a `requestToken` waits for the shell's answer. */
    tokenTimeoutMs?: number;
};

export const TOKEN_REQUEST_TIMEOUT_MS = 20_000;

/** Random request id. `randomUuid` also works outside a secure context (LAN page over plain http). */
const randomId = (): string => randomUuid();

type PendingTokenRequest = {
    requestId: string;
    promise: Promise<AccessTokenGrant | undefined>;
    settle: (grant: AccessTokenGrant | undefined) => void;
};

/**
 * The page side of the shell bridge (contract in `herp-core` `IMobileBridge`).
 *
 * Installs `herpMobileBridge.receive` on the host as a frozen, non-writable, non-configurable
 * global — a second install throws. Everything the shell sends is read through
 * `parseMobileShellMessage`; nothing but a first valid `init` is accepted before the session is
 * known, and afterwards only messages carrying that session. Token and nonce stay in this closure.
 * Outgoing messages are checked with `parseMobilePageMessage` before they leave.
 */
export function createPageBridge(options: PageBridgeOptions = {}): PageBridge {
    const host: BridgeHost = options.host ?? window;
    const tokenTimeoutMs = options.tokenTimeoutMs ?? TOKEN_REQUEST_TIMEOUT_MS;

    let session: string | undefined;
    let resolveInit: (init: MobileInit) => void = () => undefined;
    const init = new Promise<MobileInit>((resolve) => {
        resolveInit = resolve;
    });
    let pendingToken: PendingTokenRequest | undefined;
    const listeners = new Set<(event: MobileShellEvent) => void>();

    const post = (body: PageMessageBody): boolean => {
        const needsSession = body.type !== "ready" && body.type !== "error";
        if (needsSession && !session) return false;
        const message = parseMobilePageMessage({ ...body, v: 1, ...(session ? { session } : {}) });
        if (!message) {
            console.warn("[mobile bridge] refused outgoing message", body.type);
            return false;
        }
        const transport = host.ReactNativeWebView;
        if (!transport) return false;
        transport.postMessage(JSON.stringify(message));
        return true;
    };

    const receive = (raw: unknown): void => {
        const message = parseMobileShellMessage(raw);
        if (!message) return;

        if (message.type === "init") {
            if (session) return;
            session = message.session;
            resolveInit(message);
            return;
        }
        if (!session || message.session !== session) return;

        switch (message.type) {
            case "token":
                if (pendingToken?.requestId === message.requestId) {
                    pendingToken.settle({ token: message.token, expiresIn: message.expiresIn });
                }
                return;
            case "tokenUnavailable":
                if (pendingToken?.requestId === message.requestId) {
                    pendingToken.settle(undefined);
                }
                return;
            case "resume":
            case "back":
            case "pressButton":
            case "viewport":
                for (const listener of [...listeners]) {
                    try {
                        listener(message);
                    } catch (error) {
                        console.error("[mobile bridge] listener failed", error);
                    }
                }
                return;
        }
    };

    const requestToken = (): Promise<AccessTokenGrant | undefined> => {
        if (pendingToken) return pendingToken.promise;
        if (!session) return Promise.resolve(undefined);

        const requestId = randomId();
        let resolve: (grant: AccessTokenGrant | undefined) => void = () => undefined;
        const promise = new Promise<AccessTokenGrant | undefined>((r) => {
            resolve = r;
        });
        const timer = setTimeout(() => settle(undefined), tokenTimeoutMs);
        const settle = (grant: AccessTokenGrant | undefined) => {
            if (pendingToken?.requestId !== requestId) return;
            clearTimeout(timer);
            pendingToken = undefined;
            resolve(grant);
        };
        pendingToken = { requestId, promise, settle };
        if (!post({ type: "requestToken", requestId })) {
            settle(undefined);
        }
        return promise;
    };

    const subscribe = (listener: (event: MobileShellEvent) => void): (() => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    };

    Object.defineProperty(host, "herpMobileBridge", {
        value: Object.freeze({ receive }),
        writable: false,
        configurable: false,
        enumerable: false,
    });

    return { init, post, requestToken, subscribe };
}
