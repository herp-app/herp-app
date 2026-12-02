import { getRandomBytes } from "expo-crypto";
import type { MobileScreen, MobileTaskButton } from "herp-types/mobile";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, View } from "react-native";
import WebView from "react-native-webview";
import type {
    ShouldStartLoadRequest,
    WebViewErrorEvent,
    WebViewMessageEvent,
    WebViewNavigation,
    WebViewNavigationEvent,
    WebViewOpenWindowEvent,
    WebViewRenderProcessGoneEvent,
    WebViewTerminatedEvent,
} from "react-native-webview/lib/WebViewTypes";
import { useLatest } from "../app/useLatest";
import { Button } from "../components/Button";
import { SessionEndedError, type ISessionClient } from "../session/sessionClient";
import type { IServerEndpoints } from "../session/sessionStore";
import { colors, font, spacing } from "../theme/theme";
import {
    createShellBridge,
    decideNavigation,
    decideOpenWindow,
    isPageUrl,
    type IShellBridge,
    type ShellEffect,
    type ShellErrorKind,
    type ShellPlatform,
    type ShellTimer,
    type TokenRequest,
} from "./shellBridge";
import { TaskButtonBar } from "./TaskButtonBar";

/**
 * @file React Native host of one `/mobile.html` WebView: feeds its events into shellBridge, carries out
 * the returned effects and renders the native loading, "Continuing…" and error overlays, and the
 * floating task bar with the page's task buttons (only while this page is the visible one and no
 * overlay covers it); what it covers (its height plus the keyboard under it)
 * goes back to the page as the bottom inset.
 */

/** `init` and `token` get a token with at least this much left. */
// react-native-webview 14.0.1 declares `WebView<P = undefined>` with props `WebViewProps & P`, and
// `WebViewProps & undefined` is `never`. So the WebView always gets an explicit empty extra props type.
type WebViewExtraProps = Record<never, never>;
type HerpWebView = WebView<WebViewExtraProps>;

const MIN_TOKEN_VALIDITY_MS = 30_000;

const PLATFORM: ShellPlatform = Platform.OS === "ios" ? "ios" : "android";

/** What the stack host can ask of a mounted page. */
export interface IWebScreenHandle {
    /** Hardware back / the iOS chevron: native pop before `loaded`, the page decides after. */
    back(): void;
    /** Foreground again after at least `RESUME_MIN_BACKGROUND_MS`. */
    resume(): void;
    /** The page's `loaded.title`, for the iOS bar. */
    title(): string | undefined;
}

export interface IWebScreenProps {
    entryKey: string;
    /** Undefined while prewarmed: `ready` is accepted, `init` waits for the screen. */
    screen: MobileScreen | undefined;
    visible: boolean;
    /** Submitted: the page stays under a native "Continuing…" overlay. */
    continuing: boolean;
    endpoints: IServerEndpoints;
    tenant: string | undefined;
    client: ISessionClient;
    onSubmitted(key: string, taskHid: string, button: string): void;
    onNavigate(key: string, screen: MobileScreen): void;
    /** The page started a workflow job (`jobFired`). */
    onJobFired(key: string, jobId: string): void;
    /** The page closed itself (or back before `loaded`, or the user closed an error). */
    onClose(key: string): void;
    /** The top frame left the page: the host closes the screen with an error. */
    onUnexpectedNavigation(key: string): void;
    onTitle(key: string, title: string | undefined): void;
    /** The bottom safe area the page extends under (iOS home indicator); 0 where it ends above it. */
    safeAreaBottom: number;
    ref?: Ref<IWebScreenHandle>;
}

/** The page's task buttons as the bridge last reported them. */
interface ITaskBarState {
    buttons: MobileTaskButton[];
    busy: boolean;
    pressed?: string;
}

const NO_TASK_BAR: ITaskBarState = { buttons: [], busy: false };

interface IScreenError {
    kind: ShellErrorKind | "loadFailed";
    message?: string;
}

/**
 * Thin host of one `/mobile.html` WebView around the pure `shellBridge`. It feeds the
 * WebView events in and carries out the effects the bridge returns. All rules — sessions per
 * `ready`, nonces, origin checks, reply encoding, the navigation gate — live in the bridge.
 */
export function WebScreen(props: IWebScreenProps) {
    const { entryKey, screen, visible, continuing, endpoints, tenant, client, safeAreaBottom, ref } = props;
    const propsRef = useLatest(props);
    const webRef = useRef<HerpWebView>(null);
    const mounted = useRef(true);
    const timers = useRef<Partial<Record<ShellTimer, ReturnType<typeof setTimeout>>>>({});
    const bridgeRef = useRef<IShellBridge | null>(null);
    if (bridgeRef.current === null) {
        bridgeRef.current = createShellBridge({
            origin: endpoints.origin,
            pageUrl: endpoints.pageUrl,
            platform: PLATFORM,
            randomBytes: getRandomBytes,
            ...(tenant ? { tenant } : {}),
            features: [],
        });
    }
    const bridge = bridgeRef.current;

    const [webKey, setWebKey] = useState(0);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState<IScreenError | undefined>(undefined);
    const [taskBar, setTaskBar] = useState<ITaskBarState>(NO_TASK_BAR);
    const [barCoverage, setBarCoverage] = useState(0);
    const titleRef = useRef<string | undefined>(undefined);

    const runRef = useRef<(effects: ShellEffect[]) => void>(() => undefined);

    const fetchToken = useCallback((request: TokenRequest) => {
        client.getAccessToken(MIN_TOKEN_VALIDITY_MS).then((grant) => {
            if (!mounted.current) return;
            runRef.current(bridge.deliverToken(request, { ok: true, token: grant.token, expiresIn: grant.expiresIn }));
        }, (reason: unknown) => {
            if (!mounted.current) return;
            const unavailable = reason instanceof SessionEndedError ? "sessionEnded" : "offline";
            runRef.current(bridge.deliverToken(request, { ok: false, reason: unavailable }));
        });
    }, [bridge, client]);

    const run = useCallback((effects: ShellEffect[]) => {
        if (!mounted.current) return;
        for (const effect of effects) {
            switch (effect.type) {
                case "inject":
                    webRef.current?.injectJavaScript(effect.script);
                    break;
                case "needToken":
                    fetchToken(effect.request);
                    break;
                case "armTimer": {
                    const previous = timers.current[effect.timer];
                    if (previous !== undefined) clearTimeout(previous);
                    const { timer, id } = effect;
                    timers.current[timer] = setTimeout(() => {
                        timers.current[timer] = undefined;
                        runRef.current(bridge.timerFired(timer, id));
                    }, effect.ms);
                    break;
                }
                case "clearTimer": {
                    const handle = timers.current[effect.timer];
                    if (handle !== undefined) clearTimeout(handle);
                    timers.current[effect.timer] = undefined;
                    break;
                }
                case "sessionStarted":
                    setLoaded(false);
                    setError(undefined);
                    titleRef.current = undefined;
                    propsRef.current.onTitle(entryKey, undefined);
                    break;
                case "reload":
                    setError(undefined);
                    setLoaded(false);
                    webRef.current?.reload();
                    break;
                case "remount":
                    setError(undefined);
                    setLoaded(false);
                    setWebKey((value) => value + 1);
                    break;
                case "stopLoading":
                    webRef.current?.stopLoading();
                    break;
                case "error":
                    if (effect.error === "unexpectedNavigation") {
                        propsRef.current.onUnexpectedNavigation(entryKey);
                    } else {
                        const next: IScreenError = { kind: effect.error, ...(effect.message ? { message: effect.message } : {}) };
                        // A failed load explains the later ready timeout better than "too old".
                        setError((current) => (current?.kind === "loadFailed" && next.kind === "serverTooOld" ? current : next));
                    }
                    break;
                case "loaded":
                    setLoaded(true);
                    setError((current) => (current?.kind === "stillLoading" ? undefined : current));
                    titleRef.current = effect.title;
                    propsRef.current.onTitle(entryKey, effect.title);
                    break;
                case "popNative":
                case "close":
                    propsRef.current.onClose(entryKey);
                    break;
                case "openExternal":
                    Linking.openURL(effect.url).catch(() => undefined);
                    break;
                case "submitted":
                    propsRef.current.onSubmitted(entryKey, effect.taskHid, effect.button);
                    break;
                case "navigate":
                    propsRef.current.onNavigate(entryKey, effect.screen);
                    break;
                case "jobFired":
                    propsRef.current.onJobFired(entryKey, effect.jobId);
                    break;
                case "taskButtons":
                    setTaskBar(effect.buttons.length === 0
                        ? NO_TASK_BAR
                        : { buttons: effect.buttons, busy: effect.busy, ...(effect.pressed !== undefined ? { pressed: effect.pressed } : {}) });
                    break;
            }
        }
    }, [bridge, entryKey, fetchToken, propsRef]);
    useLayoutEffect(() => {
        runRef.current = run;
    }, [run]);

    // The mount's load is shell-initiated: it arms the ready timer.
    useEffect(() => {
        mounted.current = true;
        run(bridge.start());
        const pending = timers.current;
        return () => {
            mounted.current = false;
            for (const handle of Object.values(pending)) {
                if (handle !== undefined) clearTimeout(handle);
            }
        };
    }, [bridge, run]);

    // `init` waits for the screen; a prewarmed page gets it when its task is known.
    const screenSent = useRef(false);
    useEffect(() => {
        if (!screen || screenSent.current) return;
        screenSent.current = true;
        run(bridge.setScreen(screen));
    }, [bridge, run, screen]);

    // The page pads its content by what the bar covers; nothing once the task has no buttons.
    const bottomInset = taskBar.buttons.length > 0 ? barCoverage : 0;
    useEffect(() => {
        run(bridge.setBottomInset(bottomInset));
    }, [bridge, bottomInset, run]);

    const pressButton = useCallback((key: string) => run(bridge.pressButton(key)), [bridge, run]);

    useImperativeHandle(ref, () => ({
        back: () => run(bridge.back()),
        resume: () => run(bridge.resume()),
        title: () => titleRef.current,
    }), [bridge, run]);

    // ── WebView events ────────────────────────────────────────────

    const onShouldStartLoadWithRequest = useCallback((request: ShouldStartLoadRequest): boolean => {
        const decision = decideNavigation(
            { origin: endpoints.origin, pageUrl: endpoints.pageUrl, platform: PLATFORM },
            { url: request.url, isTopFrame: request.isTopFrame, navigationType: request.navigationType },
        );
        if (decision.openExternal) Linking.openURL(decision.openExternal).catch(() => undefined);
        return decision.allow;
    }, [endpoints.origin, endpoints.pageUrl]);

    const onOpenWindow = useCallback((event: WebViewOpenWindowEvent) => {
        const decision = decideOpenWindow(event.nativeEvent.targetUrl);
        if (decision.openExternal) Linking.openURL(decision.openExternal).catch(() => undefined);
    }, []);

    const onMessage = useCallback((event: WebViewMessageEvent) => {
        const native: WebViewMessageEvent["nativeEvent"] & { isMainFrame?: unknown } = event.nativeEvent;
        run(bridge.handleMessage({
            url: native.url,
            data: native.data,
            ...(typeof native.isMainFrame === "boolean" ? { isMainFrame: native.isMainFrame } : {}),
        }));
    }, [bridge, run]);

    const onLoadStart = useCallback((event: WebViewNavigationEvent) => {
        run(bridge.trackTopUrl(event.nativeEvent.url));
    }, [bridge, run]);

    const onNavigationStateChange = useCallback((navigation: WebViewNavigation) => {
        run(bridge.trackTopUrl(navigation.url));
    }, [bridge, run]);

    const onError = useCallback((event: WebViewErrorEvent) => {
        // Keep the library's own error page away; the shell renders its native state.
        event.preventDefault();
        if (!isPageUrl(event.nativeEvent.url, endpoints.pageUrl)) return;
        // A cancelled navigation (our own `stopLoading` or a refused load) is no failure.
        if (event.nativeEvent.code === -999) return;
        setError({ kind: "loadFailed", message: event.nativeEvent.description });
    }, [endpoints.pageUrl]);

    const onRenderProcessGone = useCallback((_event: WebViewRenderProcessGoneEvent) => {
        // Android: the renderer is gone, the view must not be used again.
        run(bridge.remount());
    }, [bridge, run]);

    const onContentProcessDidTerminate = useCallback((_event: WebViewTerminatedEvent) => {
        if (mounted.current) run(bridge.reload());
    }, [bridge, run]);

    // ── Native states ─────────────────────────────────────────────

    const retry = useCallback(() => {
        if (!error) return;
        if (error.kind === "offline" || error.kind === "sessionEnded") run(bridge.retryInit());
        else if (error.kind === "loadFailed") run(bridge.remount());
        else if (error.kind === "bootFailed") run(bridge.reload());
    }, [bridge, error, run]);

    const close = useCallback(() => propsRef.current.onClose(entryKey), [entryKey, propsRef]);

    const showOverlay = !loaded || continuing || error !== undefined;
    const showTaskBar = visible && !showOverlay && taskBar.buttons.length > 0;

    return (
        <View
            style={[StyleSheet.absoluteFill, !visible && styles.hidden]}
            pointerEvents={visible ? "auto" : "none"}
            importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
            accessibilityElementsHidden={!visible}
        >
            <WebView<WebViewExtraProps>
                key={webKey}
                ref={webRef}
                source={{ uri: endpoints.pageUrl }}
                style={styles.web}
                containerStyle={styles.web}
                originWhitelist={["*"]}
                onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
                onOpenWindow={onOpenWindow}
                onMessage={onMessage}
                onLoadStart={onLoadStart}
                onNavigationStateChange={onNavigationStateChange}
                onError={onError}
                onRenderProcessGone={onRenderProcessGone}
                onContentProcessDidTerminate={onContentProcessDidTerminate}
                allowFileAccess={false}
                allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false}
                mixedContentMode="never"
                allowsLinkPreview={false}
                allowsBackForwardNavigationGestures={false}
                webviewDebuggingEnabled={__DEV__}
                setSupportMultipleWindows
                javaScriptCanOpenWindowsAutomatically={false}
                contentInsetAdjustmentBehavior="never"
                automaticallyAdjustContentInsets={false}
                overScrollMode="never"
                textZoom={100}
            />
            {showTaskBar && (
                <TaskButtonBar
                    buttons={taskBar.buttons}
                    busy={taskBar.busy}
                    {...(taskBar.pressed !== undefined ? { pressed: taskBar.pressed } : {})}
                    onPress={pressButton}
                    safeAreaBottom={safeAreaBottom}
                    onCoverage={setBarCoverage}
                />
            )}
            {showOverlay && (
                <Overlay continuing={continuing} error={continuing ? undefined : error} onRetry={retry} onClose={close} />
            )}
        </View>
    );
}

interface IOverlayProps {
    continuing: boolean;
    error: IScreenError | undefined;
    onRetry: () => void;
    onClose: () => void;
}

const ERROR_TEXT: Record<IScreenError["kind"], string> = {
    serverTooOld: "Server too old or unreachable",
    bootFailed: "The page could not start",
    stillLoading: "Still loading…",
    offline: "You are offline",
    sessionEnded: "Session ended",
    unexpectedNavigation: "The page tried to leave herp",
    loadFailed: "Server not reachable",
};

/** The native loading overlay, the "Continuing…" overlay and the error states. */
function Overlay({ continuing, error, onRetry, onClose }: IOverlayProps) {
    if (continuing) {
        return (
            <View style={styles.overlay}>
                <ActivityIndicator color={colors.text} size="large" />
                <Text style={styles.overlayText}>Continuing…</Text>
            </View>
        );
    }
    if (error) {
        const retryable = error.kind === "offline" || error.kind === "loadFailed" || error.kind === "bootFailed";
        return (
            <View style={styles.overlay}>
                {error.kind === "stillLoading" && <ActivityIndicator color={colors.text} size="large" />}
                <Text style={styles.overlayTitle}>{ERROR_TEXT[error.kind]}</Text>
                {error.message && error.kind === "bootFailed" && <Text style={styles.overlayText}>{error.message}</Text>}
                <View style={styles.actions}>
                    {retryable && <Button label="Retry" onPress={onRetry} />}
                    <Button label="Close" variant="secondary" onPress={onClose} />
                </View>
            </View>
        );
    }
    return (
        <View style={styles.overlay}>
            <ActivityIndicator color={colors.text} size="large" />
        </View>
    );
}

const styles = StyleSheet.create({
    hidden: {
        opacity: 0,
    },
    web: {
        flex: 1,
        backgroundColor: colors.background,
    },
    overlay: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.background,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.lg,
        paddingHorizontal: spacing.xl,
    },
    overlayTitle: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
        textAlign: "center",
    },
    overlayText: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
    actions: {
        alignSelf: "stretch",
        gap: spacing.sm,
    },
});
