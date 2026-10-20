import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { Pressable, StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { colors, font, spacing } from "../theme/theme";
import { GlassSurface } from "./GlassSurface";

/**
 * @file Small Liquid Glass controls (iOS 26+): `GlassIconButton`, a 44 pt glass circle with an icon
 * (back chevrons, header icons, the scan screen's help), and `GlassButton`, a 44 pt glass capsule
 * with a label (Done). Both draw interactive glass through `GlassSurface` when the owner's
 * `useLiquidGlass()` says so; otherwise they render the plain control exactly as before glass
 * (`plain`: its icon or text style, its style, pressed style and hit slop), so Android, older iOS
 * and Reduce Transparency look unchanged.
 */

/** Diameter of a glass icon button and height of a glass capsule: the 44 pt touch target. */
export const GLASS_CONTROL_SIZE = 44;
/** Icon size inside a glass circle unless the button names its own. */
const GLASS_ICON_SIZE = 22;

type IconName = keyof typeof MaterialIcons.glyphMap;

/** The plain control without glass: its own box, pressed look and touch slop. */
export interface IPlainControl {
    style?: StyleProp<ViewStyle>;
    pressedStyle?: StyleProp<ViewStyle>;
    hitSlop?: number;
}

export interface IPlainIcon extends IPlainControl {
    /** Icon size of the plain control. */
    size: number;
    /** Icon color of the plain control. */
    color: string;
}

export interface IGlassIconButtonProps {
    /** From `useLiquidGlass()` of the owner. */
    glass: boolean;
    icon: IconName;
    accessibilityLabel: string;
    onPress: () => void;
    /** The control without glass, as it looked before glass. */
    plain: IPlainIcon;
    /** Another glyph inside the glass circle, e.g. a bare "?" instead of a circled one. */
    glassIcon?: IconName;
    /** Icon size inside the glass circle. */
    glassIconSize?: number;
    /** Placement on both paths (absolute position, margins); the size comes from the control. */
    style?: StyleProp<ViewStyle>;
}

/** An icon control: an interactive glass circle on iOS 26+, the plain icon button elsewhere. */
export function GlassIconButton({ glass, icon, accessibilityLabel, onPress, plain, glassIcon, glassIconSize = GLASS_ICON_SIZE, style }: IGlassIconButtonProps) {
    if (!glass) {
        return (
            <Pressable
                onPress={onPress}
                hitSlop={plain.hitSlop}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                style={({ pressed }) => [style, plain.style, pressed && plain.pressedStyle]}
            >
                <MaterialIcons name={icon} size={plain.size} color={plain.color} />
            </Pressable>
        );
    }
    return (
        <GlassSurface glass interactive style={[styles.circle, style]}>
            <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={styles.fill}>
                <MaterialIcons name={glassIcon ?? icon} size={glassIconSize} color={colors.text} />
            </Pressable>
        </GlassSurface>
    );
}

export interface IGlassButtonProps {
    /** From `useLiquidGlass()` of the owner. */
    glass: boolean;
    label: string;
    onPress: () => void;
    /** Only when the label alone does not say what the button does. */
    accessibilityLabel?: string;
    /** The text button without glass, as it looked before glass. */
    plain: IPlainControl & { textStyle: StyleProp<TextStyle> };
    /** Placement on both paths. */
    style?: StyleProp<ViewStyle>;
}

/** A text control: an interactive glass capsule on iOS 26+, the plain text button elsewhere. */
export function GlassButton({ glass, label, onPress, accessibilityLabel, plain, style }: IGlassButtonProps) {
    if (!glass) {
        return (
            <Pressable
                onPress={onPress}
                hitSlop={plain.hitSlop}
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                style={({ pressed }) => [style, plain.style, pressed && plain.pressedStyle]}
            >
                <Text style={plain.textStyle}>{label}</Text>
            </Pressable>
        );
    }
    return (
        <GlassSurface glass interactive style={[styles.capsule, style]}>
            <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={[styles.fill, styles.capsuleContent]}>
                <Text style={styles.label} numberOfLines={1}>{label}</Text>
            </Pressable>
        </GlassSurface>
    );
}

const styles = StyleSheet.create({
    circle: {
        width: GLASS_CONTROL_SIZE,
        height: GLASS_CONTROL_SIZE,
        borderRadius: GLASS_CONTROL_SIZE / 2,
    },
    capsule: {
        minWidth: GLASS_CONTROL_SIZE,
        minHeight: GLASS_CONTROL_SIZE,
        borderRadius: GLASS_CONTROL_SIZE / 2,
    },
    fill: {
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    capsuleContent: {
        paddingHorizontal: spacing.lg,
    },
    label: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
});
