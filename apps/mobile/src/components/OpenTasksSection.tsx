import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import type { IWorkflowTaskWire } from "herp-types";
import type { ReactNode } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { formatDay } from "../home/homeModel";
import { taskIsCancellable } from "../run/taskCancel";
import { openTaskIcon } from "../run/taskPresentation";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Home's "Open tasks" list: one row per workflow task with a kind icon (form to fill or
 * information to acknowledge), title, description and due day. A task its workflow marks
 * cancellable can be swiped to the left: a trash button appears, and after a confirmation the task
 * is cancelled together with its workflow run.
 */

export interface IOpenTasksSectionProps {
    tasks: readonly IWorkflowTaskWire[];
    blocked: boolean;
    onOpen: (task: IWorkflowTaskWire) => void;
    onCancel: (task: IWorkflowTaskWire) => void;
}

/** Width of the trash button behind a swiped row. */
const CANCEL_ACTION_WIDTH = 88;

/** Asks before cancelling: it ends the whole workflow run. */
function confirmCancel(task: IWorkflowTaskWire, swipeable: SwipeableMethods, onCancel: (task: IWorkflowTaskWire) => void): void {
    Alert.alert(
        "Cancel this workflow?",
        `"${task.title}" and the rest of its workflow are cancelled. Records it already created stay.`,
        [
            { text: "Keep", style: "cancel", onPress: () => swipeable.close() },
            { text: "Cancel workflow", style: "destructive", onPress: () => onCancel(task) },
        ],
        { cancelable: true, onDismiss: () => swipeable.close() },
    );
}

interface ISwipeToCancelProps {
    task: IWorkflowTaskWire;
    enabled: boolean;
    onCancel: (task: IWorkflowTaskWire) => void;
    children: ReactNode;
}

/** A row that shows a trash button when swiped to the left (only for a cancellable task). */
function SwipeToCancel({ task, enabled, onCancel, children }: ISwipeToCancelProps) {
    if (!taskIsCancellable(task)) return <>{children}</>;
    return (
        <ReanimatedSwipeable
            enabled={enabled}
            friction={2}
            rightThreshold={CANCEL_ACTION_WIDTH / 2}
            overshootRight={false}
            renderRightActions={(_progress, _translation, swipeable) => (
                <Pressable
                    onPress={() => confirmCancel(task, swipeable, onCancel)}
                    accessibilityRole="button"
                    accessibilityLabel={`Cancel ${task.title}`}
                    style={({ pressed }) => [styles.cancelAction, pressed && styles.cancelPressed]}
                >
                    <MaterialIcons name="delete" size={26} color={colors.text} />
                </Pressable>
            )}
        >
            {children}
        </ReanimatedSwipeable>
    );
}

/** "Open tasks" on home, shown only while there are any. */
export function OpenTasksSection({ tasks, blocked, onOpen, onCancel }: IOpenTasksSectionProps) {
    if (tasks.length === 0) return null;
    return (
        <View style={styles.section}>
            <Text style={styles.header} accessibilityRole="header">Open tasks</Text>
            <View style={styles.group}>
                {tasks.map((task, index) => (
                    <SwipeToCancel key={task._hid} task={task} enabled={!blocked} onCancel={onCancel}>
                        <Pressable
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
                    </SwipeToCancel>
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
        // Opaque: the trash button lies behind the row and shows only where the row moved away.
        backgroundColor: colors.surface,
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
    cancelAction: {
        width: CANCEL_ACTION_WIDTH,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.error,
    },
    cancelPressed: {
        opacity: 0.7,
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
