import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file Bottom sheet modal with title and Done button, plus the grouped label/value rows
 * (`SheetGroup`, `SheetRow`) used by the profile and tenant sheets.
 */

export interface ISheetProps {
    visible: boolean;
    title: string;
    onClose: () => void;
    children: ReactNode;
}

/**
 * A bottom sheet as an RN `<Modal>` (plan §4: Profile and Tenant). Android's back closes it
 * through `onRequestClose` before the home's BackHandler sees the press.
 */
export function Sheet({ visible, title, onClose, children }: ISheetProps) {
    const insets = useSafeAreaInsets();
    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={onClose}
            statusBarTranslucent
            navigationBarTranslucent
        >
            <View style={styles.root}>
                <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
                <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
                    <View style={styles.handle} />
                    <View style={styles.header}>
                        <Text style={styles.title} accessibilityRole="header">{title}</Text>
                        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
                            <Text style={styles.done}>Done</Text>
                        </Pressable>
                    </View>
                    <ScrollView bounces={false} contentContainerStyle={styles.content}>
                        {children}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

export interface ISheetRowProps {
    label: string;
    value: string | undefined;
}

/** A label/value row of a sheet's grouped list; rows without a value are left out. */
export function SheetRow({ label, value }: ISheetRowProps) {
    if (!value) return null;
    return (
        <View style={styles.row}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={styles.rowValue} selectable>{value}</Text>
        </View>
    );
}

export function SheetGroup({ children }: { children: ReactNode }) {
    return <View style={styles.group}>{children}</View>;
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        justifyContent: "flex-end",
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.backdrop,
    },
    sheet: {
        backgroundColor: colors.surface,
        borderTopLeftRadius: radius.lg,
        borderTopRightRadius: radius.lg,
        maxHeight: "85%",
    },
    handle: {
        alignSelf: "center",
        width: 36,
        height: 5,
        borderRadius: 3,
        backgroundColor: colors.separator,
        marginTop: spacing.sm,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
    },
    title: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
    done: {
        color: colors.primary,
        fontSize: font.headline,
    },
    content: {
        paddingHorizontal: spacing.lg,
        gap: spacing.lg,
    },
    group: {
        backgroundColor: colors.surfaceRaised,
        borderRadius: radius.md,
        overflow: "hidden",
    },
    row: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.separator,
        gap: 2,
    },
    rowLabel: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    rowValue: {
        color: colors.text,
        fontSize: font.body,
    },
});
