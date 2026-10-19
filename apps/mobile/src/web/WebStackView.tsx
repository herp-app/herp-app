import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useCallback, useState, type RefObject } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { IRunPageHandlers } from "../run/useRun";
import { topEntry, visibleEntries, type IWebStack } from "../run/webStack";
import type { ISessionClient } from "../session/sessionClient";
import type { IServerEndpoints } from "../session/sessionStore";
import { IOS_BAR_HEIGHT, colors, font, spacing } from "../theme/theme";
import { WebScreen, type IWebScreenHandle } from "./WebScreen";

/**
 * @file Renders the webStack entries from useRun as stacked WebScreen pages over home, with the iOS
 * back bar and page title; keeps each page's handle for back and resume.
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
    const [titles, setTitles] = useState<Record<string, string | undefined>>({});
    const visible = visibleEntries(stack);
    const top = topEntry(stack);
    const anyVisible = visible.length > 0;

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
    return (
        <View style={[StyleSheet.absoluteFill, anyVisible && styles.covering]} pointerEvents={anyVisible ? "auto" : "none"}>
            {isIos && anyVisible && (
                <View style={[styles.bar, { paddingTop: insets.top, height: insets.top + IOS_BAR_HEIGHT }]}>
                    <Pressable
                        onPress={back}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Back"
                        style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
                    >
                        <MaterialIcons name="chevron-left" size={32} color={colors.primary} />
                    </Pressable>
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
                    isIos && !anyVisible && { marginTop: insets.top + IOS_BAR_HEIGHT },
                ]}
            >
                {stack.entries.map((entry) => (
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
                        onClose={handlers.onClose}
                        onUnexpectedNavigation={handlers.onUnexpectedNavigation}
                        onTitle={onTitle}
                    />
                ))}
            </View>
        </View>
    );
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
