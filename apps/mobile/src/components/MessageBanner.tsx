import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { IWorkflowMessageSignal } from "herp-types";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file In-app banner for workflow Show-message signals, coloured by level and auto-dismissed
 * after 5 s (8 s for warnings and errors); fed by HomeScreen's banner queue.
 */

export interface IBannerMessage {
    id: number;
    signal: IWorkflowMessageSignal;
}

const LEVEL_COLOR: Record<IWorkflowMessageSignal["level"], string> = {
    info: colors.primary,
    success: colors.success,
    warning: colors.warning,
    error: colors.error,
};

const LEVEL_ICON: Record<IWorkflowMessageSignal["level"], "info" | "check-circle" | "warning" | "error"> = {
    info: "info",
    success: "check-circle",
    warning: "warning",
    error: "error",
};

export interface IMessageBannerProps {
    message: IBannerMessage | undefined;
    onDismiss: (id: number) => void;
}

/**
 * A workflow Show-message as an in-app banner at the top (plan §5 "Messages"), above WebViews too;
 * never an OS notification. Tap or wait to dismiss.
 */
export function MessageBanner({ message, onDismiss }: IMessageBannerProps) {
    const insets = useSafeAreaInsets();

    useEffect(() => {
        if (!message) return undefined;
        const ms = message.signal.level === "error" || message.signal.level === "warning" ? 8_000 : 5_000;
        const timer = setTimeout(() => onDismiss(message.id), ms);
        return () => clearTimeout(timer);
    }, [message, onDismiss]);

    if (!message) return null;
    const { signal } = message;
    return (
        <View style={[styles.root, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
            <Pressable
                onPress={() => onDismiss(message.id)}
                accessibilityRole="alert"
                style={[styles.banner, { borderLeftColor: LEVEL_COLOR[signal.level] }]}
            >
                <MaterialIcons name={LEVEL_ICON[signal.level]} size={22} color={LEVEL_COLOR[signal.level]} />
                <View style={styles.texts}>
                    {signal.title ? <Text style={styles.title} numberOfLines={1}>{signal.title}</Text> : null}
                    <Text style={styles.message} numberOfLines={4}>{signal.message}</Text>
                </View>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        position: "absolute",
        left: spacing.md,
        right: spacing.md,
    },
    banner: {
        flexDirection: "row",
        gap: spacing.md,
        alignItems: "flex-start",
        backgroundColor: colors.surfaceRaised,
        borderRadius: radius.md,
        borderLeftWidth: 4,
        padding: spacing.md,
        shadowColor: "#000",
        shadowOpacity: 0.5,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
    },
    texts: {
        flex: 1,
        gap: 2,
    },
    title: {
        color: colors.text,
        fontSize: font.body,
        fontWeight: "600",
    },
    message: {
        color: colors.text,
        fontSize: font.footnote + 1,
    },
});
