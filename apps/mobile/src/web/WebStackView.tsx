import { useCallback, useState, type RefObject } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassIconButton } from "../components/GlassButton";
import { useLiquidGlass } from "../components/GlassSurface";
import { CameraOverlay } from "../run/CameraOverlay";
import { DocumentScanOverlay } from "../run/DocumentScanOverlay";
import { ScannerOverlay } from "../run/ScannerOverlay";
import type { IRunPageHandlers } from "../run/useRun";
import { topEntry, visibleEntries, type IWebEntry, type IWebStack } from "../run/webStack";
import type { ISessionClient } from "../session/sessionClient";
import type { IServerEndpoints } from "../session/sessionStore";
import { IOS_BAR_HEIGHT, colors, font, spacing } from "../theme/theme";
import { WebScreen, type IWebScreenHandle } from "./WebScreen";

/**
 * @file Renders the webStack entries from useRun as stacked WebScreen pages over home, with the iOS
 * back bar and page title; keeps each page's handle for back and resume. On iOS 26+ the bar's back
 * chevron is an interactive Liquid Glass button and the bar drops its hairline (the bar stays a
 * black strip in the layout: the page starts below it, so nothing would show through glass).
 * A native entry (the code scanner, the camera, the document scanner) renders its own full-screen
 * view over everything, without the bar; the prewarmed page stays mounted underneath for its form.
 * Each page draws its own floating task bar while it is the top visible one; on iOS the pages
 * extend under the home indicator, so they get the bottom safe area to keep the bar clear of it.
 */

export interface IWebStackViewProps {
    stack: IWebStack;
    endpoints: IServerEndpoints;
    tenant: string | undefined;
    client: ISessionClient;
    handlers: IRunPageHandlers;
    /** Mounted pages by entry key, for back and resume. */
    handles: RefObject<Map<string, IWebScreenHandle>>;
}

/**
 * The WebViews over home (plan §4): every entry is one mounted page, rendered in stack order and
 * keyed by its entry key so a prewarmed page keeps its WebView when it is revealed. iOS gets a
 * 44 pt bar with a chevron and the page title; Android uses the hardware back.
 */
export function WebStackView({ stack, endpoints, tenant, client, handlers, handles }: IWebStackViewProps) {
    const insets = useSafeAreaInsets();
    const glass = useLiquidGlass();
    const [titles, setTitles] = useState<Record<string, string | undefined>>({});
    const visible = visibleEntries(stack);
    const top = topEntry(stack);
    const anyVisible = visible.length > 0;
    const pages = stack.entries.filter((entry) => !entry.native);
    const natives = visible.filter((entry) => entry.native);

    const onTitle = useCallback((key: string, title: string | undefined) => {
        setTitles((current) => (current[key] === title ? current : { ...current, [key]: title }));
    }, []);

    const back = useCallback(() => {
        if (!top) return;
        const handle = handles.current.get(top.key);
        if (handle) handle.back();
        else handlers.onClose(top.key);
    }, [handlers, handles, top]);

    if (stack.entries.length === 0) return null;

    const isIos = Platform.OS === "ios";
    // A native view covers the screen with its own controls.
    const barShown = isIos && anyVisible && !top?.native;
    return (
        <View style={[StyleSheet.absoluteFill, anyVisible && styles.covering]} pointerEvents={anyVisible ? "auto" : "none"}>
            {barShown && (
                <View style={[styles.bar, glass && styles.glassBar, { paddingTop: insets.top, height: insets.top + IOS_BAR_HEIGHT }]}>
                    <GlassIconButton
                        glass={glass}
                        icon="chevron-left"
                        glassIconSize={30}
                        accessibilityLabel="Back"
                        onPress={back}
                        plain={PLAIN_BACK}
                    />
                    <Text style={styles.title} numberOfLines={1}>{top ? titles[top.key] ?? "" : ""}</Text>
                    <View style={styles.backButton} />
                </View>
            )}
            {/* Margins, not padding: every WebScreen is absoluteFill, and an absolute child is laid out
                against its parent's padding box, so padding would not inset it. */}
            <View
                style={[
                    styles.pages,
                    !isIos && { marginTop: insets.top, marginBottom: insets.bottom },
                    isIos && !barShown && { marginTop: insets.top + IOS_BAR_HEIGHT },
                ]}
            >
                {pages.map((entry) => (
                    <WebScreen
                        key={entry.key}
                        ref={(handle: IWebScreenHandle | null) => {
                            if (handle) handles.current.set(entry.key, handle);
                            else handles.current.delete(entry.key);
                        }}
                        entryKey={entry.key}
                        screen={entry.screen}
                        visible={entry.visible && entry.key === top?.key}
                        continuing={entry.continuing}
                        endpoints={endpoints}
                        tenant={tenant}
                        client={client}
                        onSubmitted={handlers.onSubmitted}
                        onNavigate={handlers.onNavigate}
                        onJobFired={handlers.onJobFired}
                        onClose={handlers.onClose}
                        onUnexpectedNavigation={handlers.onUnexpectedNavigation}
                        onTitle={onTitle}
                        safeAreaBottom={isIos ? insets.bottom : 0}
                    />
                ))}
            </View>
            {natives.map((entry) => <NativeTaskOverlay key={entry.key} entry={entry} client={client} handlers={handlers} />)}
        </View>
    );
}

/** The full-screen view of a native entry, by its view kind. */
function NativeTaskOverlay({ entry, client, handlers }: { entry: IWebEntry; client: ISessionClient; handlers: IRunPageHandlers }) {
    const native = entry.native;
    if (!native || entry.screen?.kind !== "task") return null;
    const taskHid = entry.screen.taskHid;
    const common = {
        entryKey: entry.key,
        taskHid,
        title: native.title,
        ...(native.description ? { description: native.description } : {}),
        continuing: entry.continuing,
        client,
        onSubmitted: handlers.onSubmitted,
        onClose: handlers.onClose,
        onShowForm: handlers.onShowForm,
        ...(native.buttons ? { buttons: native.buttons } : {}),
    };
    switch (native.view.kind) {
        case "scanner":
            return <ScannerOverlay {...common} presentation={native.view.presentation} />;
        case "camera":
            return (
                <CameraOverlay
                    // A following camera task takes this entry over: it starts with its own photos.
                    key={taskHid}
                    {...common}
                    presentation={native.view.presentation}
                    intake={native.view.intake}
                    {...(native.submit ? { submit: native.submit } : {})}
                />
            );
        case "documentScanner":
            return (
                <DocumentScanOverlay
                    // A following document scanner task takes this entry over: it starts with its own scan.
                    key={taskHid}
                    {...common}
                    presentation={native.view.presentation}
                    intake={native.view.intake}
                    {...(native.submit ? { submit: native.submit } : {})}
                />
            );
    }
}

const styles = StyleSheet.create({
    covering: {
        backgroundColor: colors.background,
    },
    bar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.xs,
        backgroundColor: colors.background,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.separator,
    },
    /** iOS 26 bars have no hairline; the glass chevron sits a little off the edge. */
    glassBar: {
        paddingHorizontal: spacing.sm,
        borderBottomWidth: 0,
    },
    backButton: {
        width: 44,
        height: IOS_BAR_HEIGHT,
        alignItems: "center",
        justifyContent: "center",
    },
    pressed: {
        opacity: 0.5,
    },
    title: {
        flex: 1,
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
        textAlign: "center",
    },
    pages: {
        flex: 1,
    },
});

/** The back button without glass, unchanged from before glass. */
const PLAIN_BACK = { size: 32, color: colors.primary, hitSlop: 8, style: styles.backButton, pressedStyle: styles.pressed };
