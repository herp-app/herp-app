import type { MobileScreen, MobileShellMessage } from "herp-types";
import { isHid } from "herp-types";
import { parseMobilePageMessage } from "herp-types/utils";
import Config from "../../Config";
import { createDevTaskBar } from "./devTaskBar";

/**
 * @file DEV ONLY — stands in for the phone shell so the mobile entry runs in a desktop browser.
 * Loaded by `main.tsx` only when `import.meta.env.DEV` and no `ReactNativeWebView` exists, so it
 * never reaches a production bundle.
 *
 * - `ready` is answered with an `init` built from the query string:
 *   `?screen=task&task=<hid>` or `?screen=display&content=<hid>[&display=<hid>][&tenant=<hid>]`.
 * - Tokens come from the desktop refresh cookie (sign in on the desktop first), `expiresIn` from
 *   the token's `exp`.
 * - `taskButtons` are drawn by a plain-DOM stand-in of the native task bar (`devTaskBar.ts`); a
 *   click sends `pressButton`, the bar's height goes out as `viewport`.
 * - Every page message is logged; `window.herpDevShell.resume()` / `.back()` simulate the shell.
 */

function randomHex(bytes: number): string {
    const buffer = new Uint8Array(bytes);
    crypto.getRandomValues(buffer);
    return Array.from(buffer, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function screenFromQuery(params: URLSearchParams): MobileScreen | undefined {
    const kind = params.get("screen");
    if (kind === "task") {
        const taskHid = params.get("task");
        return isHid(taskHid) ? { kind: "task", taskHid } : undefined;
    }
    if (kind === "display") {
        const contentHid = params.get("content");
        const displayHid = params.get("display");
        if (!isHid(contentHid)) return undefined;
        return isHid(displayHid) ? { kind: "display", contentHid, displayHid } : { kind: "display", contentHid };
    }
    return undefined;
}

/** Remaining lifetime of a JWT in seconds (by its `exp`), at least 1. */
function expiresInOf(token: string): number {
    try {
        const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const claims: unknown = JSON.parse(atob(payload + "=".repeat((4 - (payload.length % 4)) % 4)));
        const exp: unknown = typeof claims === "object" && claims !== null ? Reflect.get(claims, "exp") : undefined;
        if (typeof exp === "number") return Math.max(1, Math.floor(exp - Date.now() / 1000));
    } catch {
        // fall through
    }
    return 60;
}

type CookieToken = { token: string } | { reason: "offline" | "sessionEnded" };

/** A token from the desktop refresh cookie — plain fetch, outside the page's axios interceptors. */
async function tokenFromCookie(): Promise<CookieToken> {
    try {
        const response = await fetch(`${Config.backend_uri}/users/refresh`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: "{}",
        });
        if (!response.ok) return { reason: "sessionEnded" };
        const body: unknown = await response.json();
        const token: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "token") : undefined;
        return typeof token === "string" && token ? { token } : { reason: "sessionEnded" };
    } catch {
        return { reason: "offline" };
    }
}

/** Installs the dev shell on `window`. Must run before the page posts `ready`. */
export function installDevShell(): void {
    const session = randomHex(16);
    const params = new URLSearchParams(window.location.search);

    // Like injectJavaScript: asynchronous, JSON into the fixed receive function.
    const send = (message: MobileShellMessage) => {
        setTimeout(() => window.herpMobileBridge?.receive(JSON.stringify(message)), 0);
    };

    const taskBar = createDevTaskBar(document, {
        onPress: (key) => send({ v: 1, type: "pressButton", session, key }),
        onInset: (bottomInset) => send({ v: 1, type: "viewport", session, bottomInset }),
    });

    const onPageMessage = async (raw: string) => {
        const message = parseMobilePageMessage(raw);
        if (!message) {
            console.warn("[dev shell] refused page message", raw);
            return;
        }
        console.info("[dev shell] page →", message);

        if (message.type === "ready") {
            const screen = screenFromQuery(params);
            if (!screen) {
                console.error("[dev shell] no screen: use ?screen=task&task=<hid> or ?screen=display&content=<hid>[&display=<hid>][&tenant=<hid>]");
                return;
            }
            const grant = await tokenFromCookie();
            if (!("token" in grant)) {
                console.error(`[dev shell] no token (${grant.reason}) — sign in on the desktop first`);
                return;
            }
            const tenant = params.get("tenant");
            send({
                v: 1,
                type: "init",
                session,
                token: grant.token,
                expiresIn: expiresInOf(grant.token),
                ...(tenant ? { tenant } : {}),
                screen,
                features: [],
            });
            return;
        }

        if (message.type === "taskButtons") {
            taskBar.update(message.buttons, message.busy);
            return;
        }

        if (message.type === "requestToken") {
            const grant = await tokenFromCookie();
            send("token" in grant
                ? { v: 1, type: "token", session, requestId: message.requestId, token: grant.token, expiresIn: expiresInOf(grant.token) }
                : { v: 1, type: "tokenUnavailable", session, requestId: message.requestId, reason: grant.reason });
        }
    };

    window.ReactNativeWebView = {
        postMessage: (raw: string) => {
            void onPageMessage(raw);
        },
    };
    window.herpDevShell = {
        resume: () => send({ v: 1, type: "resume", session }),
        back: () => send({ v: 1, type: "back", session }),
    };
    console.info("[dev shell] installed — window.herpDevShell.resume() / .back() simulate the shell");
}
