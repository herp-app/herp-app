import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { MobileTaskButton } from "herp-types/mobile";
import { useCallback, useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, font, radius, spacing } from "../theme/theme";
import { GlassSurface } from "./GlassSurface";
import { taskBarRows, taskButtonIcon, taskButtonLook } from "./taskButtonLayout";

/**
 * @file Workflow task buttons drawn by the shell: `TaskButtonRows` lays out a task's buttons
 * (`taskBarRows`) and `TaskButtonView` draws one with its palette colour and icon — the main action
 * filled, the others outlined. Interactive Liquid Glass capsules on iOS 26+ (the main action as
 * tinted glass), the black theme's buttons elsewhere. While busy every button is disabled and the
 * pressed one shows a spinner. Used by the page's floating task bar and the scanner's custom buttons.
 */

/** Height of one task button: a comfortable touch target. */
export const TASK_BUTTON_HEIGHT = 48;

type IconName = keyof typeof MaterialIcons.glyphMap;

export interface ITaskButtonRowsProps {
    /** From `useLiquidGlass()` of the owner. */
    glass: boolean;
    buttons: ReadonlyArray<MobileTaskButton>;
    /** A press is running: every button is disabled. */
    busy: boolean;
    /** The button that was pressed: its spinner shows while `busy`. */
    pressed?: string;
    onPress: (key: string) => void;
}

/** The buttons in rows of at most two, the main action on the right or in its own bottom row. */
export function TaskButtonRows({ glass, buttons, busy, pressed, onPress }: ITaskButtonRowsProps) {
    const rows = useMemo(() => taskBarRows(buttons), [buttons]);
    return (
        <View style={styles.rows}>
            {rows.map((row) => (
                <View key={row.map((button) => button.key).join("\u0000")} style={styles.row}>
                    {row.map((button) => (
                        <TaskButtonView
                            key={button.key}
                            glass={glass}
                            button={button}
                            disabled={busy}
                            spinning={busy && pressed === button.key}
                            onPress={onPress}
                        />
                    ))}
                </View>
            ))}
        </View>
    );
}

interface ITaskButtonViewProps {
    glass: boolean;
    button: MobileTaskButton;
    disabled: boolean;
    spinning: boolean;
    onPress: (key: string) => void;
}

/** One task button: filled or outlined in its colour, icon before the label, spinner while it runs. */
function TaskButtonView({ glass, button, disabled, spinning, onPress }: ITaskButtonViewProps) {
    const look = taskButtonLook(button);
    const icon = taskButtonIcon<IconName>(button.icon, MaterialIcons.glyphMap);
    const { key } = button;
    const press = useCallback(() => onPress(key), [key, onPress]);

    const content = spinning
        ? <ActivityIndicator color={look.text} />
        : (
            <View style={[styles.content, disabled && styles.disabled]}>
                {icon && <MaterialIcons name={icon} size={20} color={look.text} />}
                <Text style={[styles.label, { color: look.text }]} numberOfLines={1}>{button.label}</Text>
            </View>
        );
    const a11y = {
        accessibilityRole: "button" as const,
        accessibilityLabel: button.label,
        accessibilityState: { disabled, busy: spinning },
    };

    if (glass) {
        return (
            <GlassSurface glass interactive style={styles.capsule} {...(look.filled ? { tintColor: look.color } : {})}>
                <Pressable {...a11y} disabled={disabled} onPress={press} style={styles.fill}>
                    {content}
                </Pressable>
            </GlassSurface>
        );
    }
    return (
        <Pressable
            {...a11y}
            disabled={disabled}
            onPress={press}
            style={({ pressed }) => [
                styles.plain,
                look.filled ? { backgroundColor: look.color } : styles.plainOutlined,
                pressed && styles.pressed,
            ]}
        >
            {content}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    rows: {
        gap: spacing.sm,
    },
    row: {
        flexDirection: "row",
        gap: spacing.sm,
    },
    capsule: {
        flex: 1,
        minHeight: TASK_BUTTON_HEIGHT,
        borderRadius: TASK_BUTTON_HEIGHT / 2,
    },
    fill: {
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: spacing.lg,
    },
    plain: {
        flex: 1,
        minHeight: TASK_BUTTON_HEIGHT,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        alignItems: "center",
        justifyContent: "center",
    },
    plainOutlined: {
        backgroundColor: colors.surfaceRaised,
    },
    pressed: {
        opacity: 0.7,
    },
    content: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.xs,
        maxWidth: "100%",
    },
    disabled: {
        opacity: 0.4,
    },
    label: {
        flexShrink: 1,
        fontSize: font.headline,
        fontWeight: "600",
    },
});
