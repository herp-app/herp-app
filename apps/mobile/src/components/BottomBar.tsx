import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CAPSULE_HEIGHT, FLOATING_BAR_TOP_GAP, floatingBarBottomGap } from "../home/bottomBarLayout";
import { colors, font, spacing } from "../theme/theme";
import { GlassSurface } from "./GlassSurface";

/**
 * @file Home bottom bar: the profile (avatar and name) on the left, the scan button in the center
 * slot (`ScanButton`) and the active tenant with its logo on the right; each opens its sheet. On iOS 26+ these are three separate interactive Liquid
 * Glass bubbles that float over the home content (the owner places the bar absolutely, measures it
 * and pads its content, `home/bottomBarLayout.ts`); elsewhere one solid dark bar with a hairline on
 * top, in the layout.
 */

export interface IBottomBarProps {
    /** From `useLiquidGlass()` of the owner, which also lays the bar out (floating or in-layout). */
    glass: boolean;
    /** The profile picture, initials as its fallback (`UserAvatar`; `BOTTOM_BAR_AVATAR_SIZE`). */
    avatar: ReactNode;
    /** Shown next to the avatar: the real name, else the username. */
    name: string;
    /** Label of the active tenant. */
    tenant: string;
    /** Its logo (`TenantLogo`, 22 pt). */
    tenantLogo: ReactNode;
    onProfile: () => void;
    onTenant: () => void;
    /**
     * The central control between profile and tenant (the scan button while connected; sized
     * `CAPSULE_HEIGHT` on glass so all three bubbles line up). Without it the sides share the bar
     * and no gap is left.
     */
    center?: ReactNode;
}

/** Avatar size inside the bar: a little larger in the profile bubble on glass, the old size in the solid bar. */
export function bottomBarAvatarSize(glass: boolean): number {
    return glass ? BUBBLE_AVATAR_SIZE : SOLID_AVATAR_SIZE;
}

const BUBBLE_AVATAR_SIZE = 36;
const SOLID_AVATAR_SIZE = 32;

/** Profile left, scan in the center, tenant right (plan §4). */
export function BottomBar({ glass, avatar, name, tenant, tenantLogo, onProfile, onTenant, center }: IBottomBarProps) {
    const insets = useSafeAreaInsets();
    const hasCenter = center !== undefined && center !== null;
    const profileLabel = name ? `Profile ${name}` : "Profile";

    if (glass) {
        return (
            <View style={[styles.floating, { paddingBottom: floatingBarBottomGap(insets.bottom) }]} pointerEvents="box-none">
                <View style={styles.bubbleRow} pointerEvents="box-none">
                    <View style={[styles.column, styles.columnStart]} pointerEvents="box-none">
                        <GlassSurface glass interactive style={styles.pillBubble}>
                            <Pressable onPress={onProfile} accessibilityRole="button" accessibilityLabel={profileLabel} style={[styles.pillContent, styles.pillContentStart]}>
                                {avatar}
                                {name ? <Text style={styles.text} numberOfLines={1}>{name}</Text> : null}
                            </Pressable>
                        </GlassSurface>
                    </View>
                    {hasCenter && <View style={styles.centerColumn} pointerEvents="box-none">{center}</View>}
                    <View style={[styles.column, styles.columnEnd]} pointerEvents="box-none">
                        <GlassSurface glass interactive style={styles.pillBubble}>
                            <Pressable onPress={onTenant} accessibilityRole="button" accessibilityLabel={`Tenant ${tenant}`} style={styles.pillContent}>
                                <Text style={styles.text} numberOfLines={1}>{tenant}</Text>
                                {tenantLogo}
                            </Pressable>
                        </GlassSurface>
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View style={[styles.bar, styles.solid, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            <Pressable
                onPress={onProfile}
                accessibilityRole="button"
                accessibilityLabel={profileLabel}
                style={({ pressed }) => [styles.side, hasCenter && styles.split, pressed && styles.pressed]}
            >
                {avatar}
                {name ? <Text style={styles.text} numberOfLines={1}>{name}</Text> : null}
            </Pressable>
            {hasCenter && <View style={styles.center}>{center}</View>}
            <Pressable
                onPress={onTenant}
                accessibilityRole="button"
                accessibilityLabel={`Tenant ${tenant}`}
                style={({ pressed }) => [styles.side, styles.right, hasCenter && styles.split, pressed && styles.pressed]}
            >
                <Text style={[styles.text, styles.textRight]} numberOfLines={1}>{tenant}</Text>
                {tenantLogo}
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    // ── glass: three bubbles ──
    floating: {
        paddingHorizontal: spacing.md,
        paddingTop: FLOATING_BAR_TOP_GAP,
    },
    bubbleRow: {
        flexDirection: "row",
        alignItems: "center",
        minHeight: CAPSULE_HEIGHT,
    },
    /** Both side columns take equal shares, so the center bubble sits in the middle. */
    column: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
    },
    columnStart: {
        justifyContent: "flex-start",
        paddingRight: spacing.md,
    },
    columnEnd: {
        justifyContent: "flex-end",
        paddingLeft: spacing.md,
    },
    centerColumn: {
        alignItems: "center",
        justifyContent: "center",
    },
    pillBubble: {
        minHeight: CAPSULE_HEIGHT,
        borderRadius: CAPSULE_HEIGHT / 2,
        flexShrink: 1,
    },
    pillContent: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        minHeight: CAPSULE_HEIGHT,
        paddingHorizontal: spacing.lg,
        flexShrink: 1,
    },
    /** The avatar sits close to the bubble's rounded start, like the logo at the tenant's end. */
    pillContentStart: {
        paddingLeft: (CAPSULE_HEIGHT - BUBBLE_AVATAR_SIZE) / 2,
    },
    // ── solid bar ──
    bar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        gap: spacing.lg,
    },
    solid: {
        backgroundColor: colors.surface,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.separator,
    },
    side: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        flexShrink: 1,
        minHeight: 44,
    },
    /** With a center control both sides take equal shares, so the center sits in the middle. */
    split: {
        flex: 1,
    },
    center: {
        alignItems: "center",
        justifyContent: "center",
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
