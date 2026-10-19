import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font, spacing } from "../theme/theme";

/**
 * @file Home bottom bar: profile (avatar and username) on the left, active tenant with logo on the
 * right; each opens its sheet.
 */

export interface IBottomBarProps {
    /** The profile picture, initials as its fallback (`UserAvatar`, 32 pt). */
    avatar: ReactNode;
    username: string;
    /** Label of the active tenant. */
    tenant: string;
    /** Its logo (`TenantLogo`, 22 pt). */
    tenantLogo: ReactNode;
    onProfile: () => void;
    onTenant: () => void;
}

/**
 * Profile left, tenant right (plan §4). The central scan button stays hidden until the
 * ScanTrigger node exists (§7), without a placeholder gap.
 */
export function BottomBar({ avatar, username, tenant, tenantLogo, onProfile, onTenant }: IBottomBarProps) {
    const insets = useSafeAreaInsets();
    return (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            <Pressable
                onPress={onProfile}
                accessibilityRole="button"
                accessibilityLabel={`Profile ${username}`}
                style={({ pressed }) => [styles.side, pressed && styles.pressed]}
            >
                {avatar}
                <Text style={styles.text} numberOfLines={1}>{username}</Text>
            </Pressable>
            <Pressable
                onPress={onTenant}
                accessibilityRole="button"
                accessibilityLabel={`Tenant ${tenant}`}
                style={({ pressed }) => [styles.side, styles.right, pressed && styles.pressed]}
            >
                <Text style={[styles.text, styles.textRight]} numberOfLines={1}>{tenant}</Text>
                {tenantLogo}
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    bar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        backgroundColor: colors.surface,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.separator,
        gap: spacing.lg,
    },
    side: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        flexShrink: 1,
        minHeight: 44,
    },
    right: {
        justifyContent: "flex-end",
    },
    pressed: {
        opacity: 0.6,
    },
    text: {
        color: colors.text,
        fontSize: font.body,
        flexShrink: 1,
    },
    textRight: {
        textAlign: "right",
    },
});
