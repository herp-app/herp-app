import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { colors, font, radius, spacing } from "../theme/theme";

/**
 * @file The shell's shared button with primary, secondary, destructive and plain variants and a busy spinner.
 */

export type ButtonVariant = "primary" | "secondary" | "destructive" | "plain";

export interface IButtonProps {
    label: string;
    onPress: () => void;
    variant?: ButtonVariant;
    disabled?: boolean;
    busy?: boolean;
    style?: StyleProp<ViewStyle>;
}

/** The shell's one button: filled primary, grey secondary, red destructive or a plain text button. */
export function Button({ label, onPress, variant = "primary", disabled = false, busy = false, style }: IButtonProps) {
    const inactive = disabled || busy;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: inactive, busy }}
            disabled={inactive}
            onPress={onPress}
            style={({ pressed }) => [
                styles.base,
                variantStyles[variant],
                pressed && styles.pressed,
                inactive && styles.disabled,
                style,
            ]}
        >
            {busy
                ? <ActivityIndicator color={variant === "primary" ? colors.onPrimary : colors.text} />
                : <Text style={[styles.label, labelStyles[variant]]}>{label}</Text>}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    base: {
        minHeight: 48,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        alignItems: "center",
        justifyContent: "center",
    },
    pressed: {
        opacity: 0.7,
    },
    disabled: {
        opacity: 0.4,
    },
    label: {
        fontSize: font.headline,
        fontWeight: "600",
    },
});

const variantStyles = StyleSheet.create({
    primary: { backgroundColor: colors.primary },
    secondary: { backgroundColor: colors.surfaceRaised },
    destructive: { backgroundColor: colors.surfaceRaised },
    plain: { backgroundColor: "transparent", minHeight: 40 },
});

const labelStyles = StyleSheet.create({
    primary: { color: colors.onPrimary },
    secondary: { color: colors.text },
    destructive: { color: colors.error },
    plain: { color: colors.primary },
});
