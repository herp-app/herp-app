import { useEffect } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import type { IRunStatus } from "../run/useRun";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Strip above the bottom bar showing a run's outcome by tone, dismissed on tap or after a timeout.
 */

const VISIBLE_MS: Record<IRunStatus["tone"], number> = {
    success: 3_000,
    neutral: 4_000,
    error: 8_000,
};

export interface IStatusStripProps {
    status: IRunStatus | undefined;
    onDismiss: () => void;
}

/** A run's outcome above the bottom bar (plan §5 "Status strip"); tap or wait to dismiss. */
export function StatusStrip({ status, onDismiss }: IStatusStripProps) {
    useEffect(() => {
        if (!status) return undefined;
        const timer = setTimeout(onDismiss, VISIBLE_MS[status.tone]);
        return () => clearTimeout(timer);
    }, [status, onDismiss]);

    if (!status) return null;
    return (
        <Pressable
            onPress={onDismiss}
            accessibilityRole="alert"
            style={[styles.strip, toneStyles[status.tone]]}
        >
            <Text style={[styles.text, status.tone === "success" && styles.textOnSuccess]} numberOfLines={3}>{status.text}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    strip: {
        marginHorizontal: spacing.lg,
        marginBottom: spacing.sm,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
    },
    text: {
        color: colors.text,
        fontSize: font.body,
        fontWeight: "600",
    },
    textOnSuccess: {
        color: colors.onPrimary,
    },
});

const toneStyles = StyleSheet.create({
    success: { backgroundColor: colors.success },
    error: { backgroundColor: colors.error },
    neutral: { backgroundColor: colors.surfaceRaised },
});
