import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { IWorkflowTaskWire } from "herp-types";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDay } from "../home/homeModel";
import { openTaskIcon } from "../run/taskPresentation";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Home's "Open tasks" list: one row per workflow task with a kind icon (form to fill or
 * information to acknowledge), title, description and due day.
 */

export interface IOpenTasksSectionProps {
    tasks: readonly IWorkflowTaskWire[];
    blocked: boolean;
    onOpen: (task: IWorkflowTaskWire) => void;
}

/** "Open tasks" on home (plan §4), shown only while there are any. */
export function OpenTasksSection({ tasks, blocked, onOpen }: IOpenTasksSectionProps) {
    if (tasks.length === 0) return null;
    return (
        <View style={styles.section}>
            <Text style={styles.header} accessibilityRole="header">Open tasks</Text>
            <View style={styles.group}>
                {tasks.map((task, index) => (
                    <Pressable
                        key={task._hid}
                        disabled={blocked}
                        onPress={() => onOpen(task)}
                        accessibilityRole="button"
                        accessibilityLabel={task.title}
                        style={({ pressed }) => [
                            styles.row,
                            index > 0 && styles.rowDivider,
                            pressed && styles.pressed,
                            blocked && styles.blocked,
                        ]}
                    >
                        <MaterialIcons name={openTaskIcon(task)} size={22} color={colors.primary} />
                        <View style={styles.texts}>
                            <Text style={styles.title} numberOfLines={1}>{task.title}</Text>
                            {task.description ? <Text style={styles.subtitle} numberOfLines={1}>{task.description}</Text> : null}
                        </View>
                        {task.due ? <Text style={styles.due}>{formatDay(task.due)}</Text> : null}
                        <MaterialIcons name="chevron-right" size={22} color={colors.textTertiary} />
                    </Pressable>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    section: {
        gap: spacing.sm,
    },
    header: {
        color: colors.textSecondary,
        fontSize: font.footnote,
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: 0.5,
    },
    group: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        overflow: "hidden",
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        minHeight: 56,
    },
    rowDivider: {
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.separator,
    },
    pressed: {
        backgroundColor: colors.surfaceRaised,
    },
    blocked: {
        opacity: 0.45,
    },
    texts: {
        flex: 1,
        gap: 2,
    },
    title: {
        color: colors.text,
        fontSize: font.body,
    },
    subtitle: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    due: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
});
