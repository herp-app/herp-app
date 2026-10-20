import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { colors } from "../theme/theme";
import { GLASS_CONTROL_SIZE } from "./GlassButton";
import { GlassSurface } from "./GlassSurface";

/**
 * @file The home scan button in the bottom bar's center slot (follow-ups §3): opens the camera for
 * herp scan codes. An interactive Liquid Glass bubble on iOS 26+ (as large as the bar's other
 * bubbles), a raised dark circle in the black theme elsewhere; dimmed and inert while a run is
 * active, with a spinner while a scanned code's run starts.
 */

export interface IScanButtonProps {
    /** From `useLiquidGlass()` of the owner. */
    glass: boolean;
    /** A run is active (or the tenant switches): no new start. */
    disabled: boolean;
    /** The run of a scanned code is starting. */
    starting: boolean;
    onPress: () => void;
    /** Diameter in pt; the glass bar passes its bubble height. Default: the glass control size. */
    size?: number;
}

const ICON_SIZE = 24;

export function ScanButton({ glass, disabled, starting, onPress, size = GLASS_CONTROL_SIZE }: IScanButtonProps) {
    const inert = disabled || starting;
    const circle = useMemo(() => ({ width: size, height: size, borderRadius: size / 2 }), [size]);
    const content = starting
        ? <ActivityIndicator color={colors.text} />
        : <MaterialIcons name="qr-code-scanner" size={ICON_SIZE} color={colors.text} />;
    const press = (
        <Pressable
            onPress={onPress}
            disabled={inert}
            accessibilityRole="button"
            accessibilityLabel="Scan a herp code"
            accessibilityState={{ disabled: inert, busy: starting }}
            style={({ pressed }) => [styles.fill, !glass && pressed && styles.pressed]}
        >
            {content}
        </Pressable>
    );
    return (
        <View style={[circle, disabled && !starting && styles.disabled]}>
            {glass
                ? <GlassSurface glass interactive style={circle}>{press}</GlassSurface>
                : <View style={[circle, styles.solid]}>{press}</View>}
        </View>
    );
}

const styles = StyleSheet.create({
    solid: {
        backgroundColor: colors.surfaceRaised,
    },
    fill: {
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    pressed: {
        opacity: 0.6,
    },
    disabled: {
        opacity: 0.45,
    },
});
