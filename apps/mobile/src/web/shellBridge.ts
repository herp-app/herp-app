import type { MobilePageMessage, MobileScreen, MobileScreenKind, MobileShellMessage, MobileTaskButton, MobileTokenUnavailableReason } from "herp-types/mobile";
import {
    MOBILE_OPEN_EXTERNAL_PROTOCOLS,
    MOBILE_PAGE_PATH,
    MOBILE_VIEWPORT_MAX_BOTTOM_INSET,
    parseMobilePageMessage,
    parseMobileShellMessage,
} from "herp-types/mobile";

/**
 * @file Shell side of the WebView bridge (plan §6, contract in herp-types `IMobileBridge`). One bridge
 * per WebView; `WebScreen.tsx` is a thin host that feeds WebView events in and carries out the
 * returned effects. Pure module: no React Native import, the random source is injected, and timers
 * are effects (`armTimer` / `clearTimer`) that the host turns into real timeouts and reports back
 * through `timerFired`.
 *
 * Page sessions come from `ready`, not from load events: each document posts `ready` exactly once,
 * and every valid `ready` starts a new session with a fresh nonce and a new generation. Replies
 * capture the generation of the message that caused them and are dropped when it changed.
 *
 * Task buttons: the page posts the open task's buttons (`taskButtons`); the bridge keeps the latest
 * list per session and hands it to the host as a `taskButtons` effect for its floating bar, cleared
 * (empty list) when the session ends (new `ready`, shell-initiated load, terminal error). A tap
 * becomes `pressButton` only for a key of that list, not while the page is busy and not while an
 * earlier press still waits for the page's answer (its next `taskButtons`, or `PRESS_ANSWER_TIMEOUT_MS`
 * for a press the page ignored) — so a quick second tap can never move the spinner onto a button
 * the page did not run. The pressed key rides along in the effect so the host draws the spinner on it. The bar's height reaches the page
 * as `viewport.bottomInset`, re-sent to every new session after its `init`.
 */

export type ShellPlatform = "ios" | "android";

/** No valid `ready` this long after a shell-initiated load: "Server too old or unreachable". */
export const READY_TIMEOUT_MS = 10_000;
/** No `loaded` this long after `init`: "Still loading". */
export const LOADED_TIMEOUT_MS = 20_000;
/** `resume` is sent only after at least this long in the background. */
export const RESUME_MIN_BACKGROUND_MS = 3_000;
/** A press the page has not answered (no `taskButtons`) this long no longer blocks the bar. */
export const PRESS_ANSWER_TIMEOUT_MS = 2_000;
/** Bytes of the session nonce (128 bit). */
export const NONCE_BYTES = 16;

export interface IShellBridgeConfig {
    /** Server origin, e.g. `https://herp.his`. */
    origin: string;
    /** `<origin>/mobile.html`. */
    pageUrl: string;
    platform: ShellPlatform;
    /** expo-crypto `getRandomBytes` on the device. */
    randomBytes: (length: number) => Uint8Array;
    tenant?: string;
    /** `init.features`. */
    features?: string[];
}

/** Native error states the host renders. */
export type ShellErrorKind =
    /** No valid `ready` in time, or the page does not support the screen: "Server too old or unreachable". Close. */
    | "serverTooOld"
    /** The page could not boot: Retry (one reload) and Close. */
    | "bootFailed"
    /** No `loaded` in time after `init`: "Still loading", Close. A later `loaded` still lifts the overlay. */
    | "stillLoading"
    /** No token for `init`: the native Offline state with Retry (`retryInit`). */
    | "offline"
    /** No token for `init` because the session is over. */
    | "sessionEnded"
    /** The top frame left the page: the screen closes. */
    | "unexpectedNavigation";

export type ShellTimer = "ready" | "loaded" | "press";

export type TokenRequest =
    | { purpose: "init"; generation: number; nonce: string }
    | { purpose: "token"; generation: number; nonce: string; requestId: string };

export type TokenResult =
    | { ok: true; token: string; expiresIn: number }
    | { ok: false; reason: MobileTokenUnavailableReason };

export type ShellEffect =
    /** `webView.injectJavaScript(script)`. */
    | { type: "inject"; script: string }
    /** Get a token with ≥ 30 s left (`sessionClient.getAccessToken`) and pass it to `deliverToken`. */
    | { type: "needToken"; request: TokenRequest }
    | { type: "armTimer"; timer: ShellTimer; id: number; ms: number }
    | { type: "clearTimer"; timer: ShellTimer }
    /** A new page session began: show the loading overlay again, `back` is native until `loaded`. */
    | { type: "sessionStarted" }
    | { type: "reload" }
    /** New WebView key (Android render process gone). */
    | { type: "remount" }
    | { type: "stopLoading" }
    | { type: "error"; error: ShellErrorKind; message?: string }
    /** Lift the overlay; `title` for the iOS bar. */
    | { type: "loaded"; title?: string }
    /** Back before the page's `loaded`: the shell pops the screen itself. */
    | { type: "popNative" }
    | { type: "openExternal"; url: string }
    | { type: "close" }
    | { type: "submitted"; taskHid: string; button: string }
    | { type: "navigate"; screen: MobileScreen }
    /** The page started a workflow job: it counts as fired on this phone. */
    | { type: "jobFired"; jobId: string }
    /**
     * The open task's buttons for the floating bar; an empty list removes it. `busy`: a press runs,
     * all buttons are disabled; `pressed` is the button the user tapped (spinner while busy).
     */
    | { type: "taskButtons"; buttons: MobileTaskButton[]; busy: boolean; pressed?: string };

/** `nativeEvent` of `onMessage`. */
export interface IBridgeMessageEvent {
    url: string;
    data: string;
    /** iOS reports it on some versions; when present and false the message is refused. */
    isMainFrame?: boolean;
}

export interface IShellBridgeSnapshot {
    generation: number;
    hasSession: boolean;
    initSent: boolean;
    loaded: boolean;
    title: string | undefined;
    failed: ShellErrorKind | undefined;
}

export interface IShellBridge {
    /** The mount's load (shell-initiated): arms the ready timer. */
    start(): ShellEffect[];
    /** Shell-initiated reload (Retry, `reloadRequired`, iOS content process gone). */
    reload(): ShellEffect[];
    /** Shell-initiated remount (Android render process gone). */
    remount(): ShellEffect[];
    /** Top-frame URL from `onLoadStart` / `onNavigationStateChange`. */
    trackTopUrl(url: string): ShellEffect[];
    handleMessage(event: IBridgeMessageEvent): ShellEffect[];
    /** The screen this page shows. `init` waits for it; set once per page. */
    setScreen(screen: MobileScreen): ShellEffect[];
    deliverToken(request: TokenRequest, result: TokenResult): ShellEffect[];
    /** Retry from the native Offline state: asks for the `init` token again. */
    retryInit(): ShellEffect[];
    /** Hardware back / the iOS chevron. */
    back(): ShellEffect[];
    /** Foreground again; the host checks `RESUME_MIN_BACKGROUND_MS`. */
    resume(): ShellEffect[];
    timerFired(timer: ShellTimer, id: number): ShellEffect[];
    /** The user tapped a button of the task bar: `pressButton` for a key of the page's current list. */
    pressButton(key: string): ShellEffect[];
    /** CSS pixels the shell covers at the bottom of the WebView (the task bar), sent as `viewport`. */
    setBottomInset(px: number): ShellEffect[];
    snapshot(): IShellBridgeSnapshot;
}

// ── Pure helpers ───────────────────────────────────────────────────────

/** Bytes as lower-case hex. */
export function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parseUrl(value: string): URL | undefined {
    try {
        return new URL(value);
    } catch {
        return undefined;
    }
}

/** The URL without its fragment, normalised by the URL parser; undefined when it does not parse. */
export function withoutHash(value: string): string | undefined {
    const url = parseUrl(value);
    if (!url) return undefined;
    url.hash = "";
    return url.href;
}

/** True when `url` is the page itself (any fragment). */
export function isPageUrl(url: string, pageUrl: string): boolean {
    return withoutHash(url) === pageUrl;
}

function isExternalScheme(url: URL): boolean {
    return MOBILE_OPEN_EXTERNAL_PROTOCOLS.includes(url.protocol);
}

/** Escapes what a JS string literal must not carry raw, and `<` so no `</script>` survives. */
function escapeForScript(literal: string): string {
    return literal.replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029").replace(/</g, "\\u003c");
}

/**
 * The only script the shell ever injects. The message is JSON-encoded twice: the page's
 * `receive` gets a string it parses itself, so no text from the page ever reaches the script
 * outside that string literal. The location guard makes it a no-op on any other document.
 * Returns undefined for a message the contract refuses.
 */
export function buildReplyScript(origin: string, message: MobileShellMessage): string | undefined {
    const checked = parseMobileShellMessage(message);
    if (!checked) return undefined;
    const originLiteral = escapeForScript(JSON.stringify(origin));
    const pathLiteral = escapeForScript(JSON.stringify(MOBILE_PAGE_PATH));
    const payloadLiteral = escapeForScript(JSON.stringify(JSON.stringify(checked)));
    return `(function(){if(location.origin!==${originLiteral}||location.pathname!==${pathLiteral})return;`
        + `var b=window.herpMobileBridge;b&&b.receive(${payloadLiteral});})();true;`;
}

export interface INavigationRequest {
    url: string;
    /** iOS: false for subframes. Android hardcodes true. */
    isTopFrame?: boolean;
    /** iOS: `click`, `other`, … */
    navigationType?: string;
}

export interface INavigationDecision {
    /** `onShouldStartLoadWithRequest`'s answer. */
    allow: boolean;
    /** Hand this URL to `Linking.openURL`. */
    openExternal?: string;
}

/**
 * The single navigation gate (`onShouldStartLoadWithRequest`, with `originWhitelist={["*"]}` so
 * the library never opens anything itself). Origins are compared exactly via `URL.origin`.
 */
export function decideNavigation(
    config: Pick<IShellBridgeConfig, "origin" | "pageUrl" | "platform">,
    request: INavigationRequest,
): INavigationDecision {
    const url = parseUrl(request.url);
    if (!url) return { allow: false };

    if (config.platform === "android") {
        // Frames cannot be told apart: same origin only, everything else cancelled silently.
        // Clicks leave through the page's link guard (`openExternal`).
        return { allow: url.origin === config.origin };
    }

    if (request.isTopFrame === false) {
        if (request.url === "about:blank" || request.url === "about:srcdoc") return { allow: true };
        if (url.protocol === "blob:") return { allow: url.origin === config.origin };
        return { allow: (url.protocol === "https:" || url.protocol === "http:") && url.origin === config.origin };
    }

    if (isPageUrl(request.url, config.pageUrl)) return { allow: true };
    if (request.navigationType === "click" && isExternalScheme(url)) {
        return { allow: false, openExternal: url.href };
    }
    return { allow: false };
}

/** `onOpenWindow`: http(s), tel and mailto go to `Linking`, everything else is dropped. */
export function decideOpenWindow(targetUrl: string): { openExternal?: string } {
    const url = parseUrl(targetUrl);
    return url && isExternalScheme(url) ? { openExternal: url.href } : {};
}

/** A bottom inset as the contract carries it: whole CSS pixels from 0 to the contract's maximum. */
export function normalizeBottomInset(px: number): number {
    if (!Number.isFinite(px) || px <= 0) return 0;
    return Math.min(Math.ceil(px), MOBILE_VIEWPORT_MAX_BOTTOM_INSET);
}

// ── Bridge ─────────────────────────────────────────────────────────────

/** Error states after which the page gets no more messages until a shell-initiated load. */
function isTerminal(error: ShellErrorKind | undefined): boolean {
    return error === "unexpectedNavigation" || error === "serverTooOld" || error === "bootFailed";
}

interface IPageSession {
    nonce: string;
    screens: MobileScreenKind[];
    initPending: boolean;
    initSent: boolean;
    loaded: boolean;
    title: string | undefined;
    /** The page's last `taskButtons`. */
    buttons: MobileTaskButton[];
    busy: boolean;
    /** The key the user last tapped; cleared when the page's busy state ends. */
    pressed: string | undefined;
    /** A press went to the page and its answer (the next `taskButtons`) is still out. */
    pressPending: boolean;
    /** The `viewport.bottomInset` this session got last (0 until one was sent). */
    insetSent: number;
}

export function createShellBridge(config: IShellBridgeConfig): IShellBridge {
    let generation = 0;
    let session: IPageSession | undefined;
    let screen: MobileScreen | undefined;
    let topUrl: string | undefined;
    let failed: ShellErrorKind | undefined;
    let autoReloads = 0;
    let timerSeq = 0;
    let bottomInset = 0;
    const timers: Record<ShellTimer, number | undefined> = { ready: undefined, loaded: undefined, press: undefined };

    const arm = (timer: ShellTimer, ms: number): ShellEffect => {
        timerSeq += 1;
        timers[timer] = timerSeq;
        return { type: "armTimer", timer, id: timerSeq, ms };
    };

    const disarm = (timer: ShellTimer): ShellEffect[] => {
        if (timers[timer] === undefined) return [];
        timers[timer] = undefined;
        return [{ type: "clearTimer", timer }];
    };

    /** The session's buttons go away: the host removes its bar. */
    const dropButtons = (): ShellEffect[] => {
        if (!session || session.buttons.length === 0) return [];
        session.buttons = [];
        session.busy = false;
        session.pressed = undefined;
        session.pressPending = false;
        return [{ type: "taskButtons", buttons: [], busy: false }];
    };

    const fail = (error: ShellErrorKind, message?: string): ShellEffect[] => {
        failed = error;
        // Terminal errors end the page's session for the shell: its buttons cannot be pressed any more.
        const cleared = isTerminal(error) ? [...dropButtons(), ...disarm("press")] : [];
        return [...cleared, ...disarm("ready"), ...disarm("loaded"), { type: "error", error, ...(message ? { message } : {}) }];
    };

    const inject = (message: MobileShellMessage): ShellEffect[] => {
        const script = buildReplyScript(config.origin, message);
        return script ? [{ type: "inject", script }] : [];
    };

    /** A shell-initiated load: the old document and everything waiting for it are gone. */
    const shellLoad = (effect: ShellEffect | undefined): ShellEffect[] => {
        const cleared = dropButtons();
        generation += 1;
        session = undefined;
        failed = undefined;
        topUrl = config.pageUrl;
        return [...cleared, ...disarm("loaded"), ...disarm("press"), arm("ready", READY_TIMEOUT_MS), ...(effect ? [effect] : [])];
    };

    /** `needToken` for `init` once the page is ready and the screen is known. */
    const maybeInit = (): ShellEffect[] => {
        if (!session || !screen || failed || session.initSent || session.initPending) return [];
        if (!session.screens.includes(screen.kind)) return fail("serverTooOld");
        session.initPending = true;
        return [{ type: "needToken", request: { purpose: "init", generation, nonce: session.nonce } }];
    };

    const isTrackedPage = (): boolean => topUrl !== undefined && isPageUrl(topUrl, config.pageUrl);

    const acceptsFrame = (event: IBridgeMessageEvent): boolean => {
        if (event.isMainFrame === false) return false;
        const url = parseUrl(event.url);
        if (!url || url.origin !== config.origin) return false;
        // Android reports only the frame's origin; there the nonce is the only frame discriminator.
        return config.platform === "android" || url.pathname === MOBILE_PAGE_PATH;
    };

    const onReady = (message: Extract<MobilePageMessage, { type: "ready" }>): ShellEffect[] => {
        if (!isTrackedPage()) return [];
        const cleared = dropButtons();
        generation += 1;
        failed = undefined;
        session = {
            nonce: toHex(config.randomBytes(NONCE_BYTES)),
            screens: [...message.screens],
            initPending: false,
            initSent: false,
            loaded: false,
            title: undefined,
            buttons: [],
            busy: false,
            pressed: undefined,
            pressPending: false,
            insetSent: 0,
        };
        return [...cleared, ...disarm("ready"), ...disarm("loaded"), ...disarm("press"), { type: "sessionStarted" }, ...maybeInit()];
    };

    const onError = (message: Extract<MobilePageMessage, { type: "error" }>): ShellEffect[] => {
        if (message.code === "reloadRequired") {
            if (autoReloads < 1) {
                autoReloads += 1;
                return shellLoad({ type: "reload" });
            }
            return fail("bootFailed", message.message);
        }
        return fail("bootFailed", message.message);
    };

    const handleMessage = (event: IBridgeMessageEvent): ShellEffect[] => {
        if (!acceptsFrame(event)) return [];
        const message = parseMobilePageMessage(event.data);
        if (!message) return [];

        if (isTerminal(failed)) return [];

        if (message.type === "ready") return onReady(message);

        if (message.type === "error" && message.session === undefined) {
            // `error` goes out without a session before `init`. A forged one can only cause a reload
            // or the native error, so the tracked page is enough.
            return isTrackedPage() ? onError(message) : [];
        }

        if (!session || message.session !== session.nonce) return [];

        switch (message.type) {
            case "error":
                return onError(message);
            case "loaded": {
                session.loaded = true;
                session.title = message.title;
                if (failed === "stillLoading") failed = undefined;
                return [...disarm("loaded"), { type: "loaded", ...(message.title !== undefined ? { title: message.title } : {}) }];
            }
            case "requestToken":
                return [{ type: "needToken", request: { purpose: "token", generation, nonce: session.nonce, requestId: message.requestId } }];
            case "submitted":
                return [{ type: "submitted", taskHid: message.taskHid, button: message.button }];
            case "navigate":
                return [{ type: "navigate", screen: message.screen }];
            case "openExternal":
                return [{ type: "openExternal", url: message.url }];
            case "close":
                return [{ type: "close" }];
            case "jobFired":
                return [{ type: "jobFired", jobId: message.jobId }];
            case "taskButtons": {
                const wasBusy = session.busy;
                session.buttons = message.buttons;
                session.busy = message.busy;
                const pressed = session.pressed;
                // The press is over once the page is no longer busy, or when its button is gone.
                if ((wasBusy && !message.busy) || (pressed !== undefined && !message.buttons.some((button) => button.key === pressed))) {
                    session.pressed = undefined;
                }
                // Any answer releases the bar for the next press (the busy flag guards it from here).
                const answered = session.pressPending ? disarm("press") : [];
                session.pressPending = false;
                return [...answered, buttonsEffect(session)];
            }
        }
    };

    /** The host's view of the session's buttons. */
    const buttonsEffect = (current: IPageSession): ShellEffect => ({
        type: "taskButtons",
        buttons: current.buttons,
        busy: current.busy,
        ...(current.pressed !== undefined ? { pressed: current.pressed } : {}),
    });

    /** `viewport` when the page got `init` and its inset differs from the wanted one. */
    const syncInset = (): ShellEffect[] => {
        if (!session?.initSent || isTerminal(failed) || session.insetSent === bottomInset) return [];
        const effects = inject({ v: 1, type: "viewport", session: session.nonce, bottomInset });
        if (effects.length > 0) session.insetSent = bottomInset;
        return effects;
    };

    const deliverToken = (request: TokenRequest, result: TokenResult): ShellEffect[] => {
        // The page reloaded (or the shell reloaded it) while the token was fetched: drop the reply.
        if (request.generation !== generation || !session || session.nonce !== request.nonce) return [];
        if (isTerminal(failed)) return [];

        if (request.purpose === "token") {
            return inject(result.ok
                ? { v: 1, type: "token", session: session.nonce, requestId: request.requestId, token: result.token, expiresIn: Math.max(1, Math.floor(result.expiresIn)) }
                : { v: 1, type: "tokenUnavailable", session: session.nonce, requestId: request.requestId, reason: result.reason });
        }

        session.initPending = false;
        if (session.initSent || !screen) return [];
        if (!result.ok) return fail(result.reason);

        const effects = inject({
            v: 1,
            type: "init",
            session: session.nonce,
            token: result.token,
            expiresIn: Math.max(1, Math.floor(result.expiresIn)),
            ...(config.tenant ? { tenant: config.tenant } : {}),
            screen,
            features: [...(config.features ?? [])],
        });
        if (effects.length === 0) return fail("bootFailed", "Invalid init");
        session.initSent = true;
        failed = undefined;
        return [...effects, ...syncInset(), arm("loaded", LOADED_TIMEOUT_MS)];
    };

    return {
        start: () => shellLoad(undefined),
        reload: () => shellLoad({ type: "reload" }),
        remount: () => shellLoad({ type: "remount" }),
        trackTopUrl(url) {
            topUrl = url;
            if (failed === "unexpectedNavigation" || isPageUrl(url, config.pageUrl)) return [];
            return [{ type: "stopLoading" }, ...fail("unexpectedNavigation")];
        },
        handleMessage,
        setScreen(next) {
            if (session?.initSent || session?.initPending) return [];
            screen = next;
            return maybeInit();
        },
        deliverToken,
        retryInit() {
            if (failed !== "offline" && failed !== "sessionEnded") return [];
            failed = undefined;
            return maybeInit();
        },
        back() {
            if (session?.loaded && !failed) return inject({ v: 1, type: "back", session: session.nonce });
            return [{ type: "popNative" }];
        },
        resume() {
            if (!session?.initSent || isTerminal(failed)) return [];
            return inject({ v: 1, type: "resume", session: session.nonce });
        },
        timerFired(timer, id) {
            if (timers[timer] !== id) return [];
            timers[timer] = undefined;
            if (timer === "ready") return session ? [] : fail("serverTooOld");
            if (timer === "press") {
                if (!session?.pressPending) return [];
                // The page ignored the press: release the bar, no spinner unless the page is busy.
                session.pressPending = false;
                if (!session.busy) session.pressed = undefined;
                return [buttonsEffect(session)];
            }
            if (session && !session.loaded) {
                failed = "stillLoading";
                return [{ type: "error", error: "stillLoading" }];
            }
            return [];
        },
        pressButton(key) {
            if (!session?.initSent || isTerminal(failed) || session.busy || session.pressPending) return [];
            if (!session.buttons.some((button) => button.key === key)) return [];
            const effects = inject({ v: 1, type: "pressButton", session: session.nonce, key });
            if (effects.length === 0) return [];
            session.pressed = key;
            session.pressPending = true;
            return [...effects, arm("press", PRESS_ANSWER_TIMEOUT_MS)];
        },
        setBottomInset(px) {
            bottomInset = normalizeBottomInset(px);
            return syncInset();
        },
        snapshot: () => ({
            generation,
            hasSession: session !== undefined,
            initSent: session?.initSent ?? false,
            loaded: session?.loaded ?? false,
            title: session?.title,
            failed,
        }),
    };
}
