import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { drawsGlass, glassPending } from "../theme/glass";
import { colors } from "../theme/theme";

/**
 * @file Liquid Glass surface of the shell (iOS 26+, expo-glass-effect): `GlassProvider` resolves
 * once for the app whether glass is drawn (`theme/glass.ts`; no glass until Reduce Transparency is
 * known, `useGlassPending`), `useLiquidGlass` reads that, and `GlassSurface` draws a dark, tinted
 * `GlassView` then (interactive for controls, `GlassButton`; an owner may tint it, e.g. a filled
 * task button) and the solid dark surface otherwise (Android, older iOS, Reduce Transparency).
 */

/** Longest wait for the Reduce Transparency answer before the app settles on the solid surfaces. */
const REDUCE_TRANSPARENCY_TIMEOUT_MS = 1_000;

/** Asks expo-glass-effect once; a build without its native module counts as no glass. */
function readGlassAvailability(): { liquidGlassAvailable: boolean; glassEffectAPIAvailable: boolean } {
    try {
        return { liquidGlassAvailable: isLiquidGlassAvailable(), glassEffectAPIAvailable: isGlassEffectAPIAvailable() };
    } catch {
        return { liquidGlassAvailable: false, glassEffectAPIAvailable: false };
    }
}

/** The shell's glass decision: drawn or not, and whether it still waits for Reduce Transparency. */
interface IGlassState {
    glass: boolean;
    pending: boolean;
}

/** Without a `GlassProvider` (tests, previews): the solid surfaces, settled. */
const GlassContext = createContext<IGlassState>({ glass: false, pending: false });

/**
 * Resolves the glass decision once for the whole app: availability once, Reduce Transparency once
 * plus its change events (only on a glass-capable device). Every `useLiquidGlass()` reads this, so
 * a screen mounted later never starts on glass and then turns solid.
 */
export function GlassProvider({ children }: { children?: ReactNode }) {
    const [availability] = useState(readGlassAvailability);
    const capable = Platform.OS === "ios" && availability.liquidGlassAvailable && availability.glassEffectAPIAvailable;
    const [reduceTransparency, setReduceTransparency] = useState<boolean | undefined>(undefined);
    useEffect(() => {
        if (!capable) return undefined;
        let active = true;
        // No answer (rejected or never settling): the solid surfaces, as with Reduce Transparency on.
        const settleSolid = () => {
            if (active) setReduceTransparency((current) => current ?? true);
        };
        const timeout = setTimeout(settleSolid, REDUCE_TRANSPARENCY_TIMEOUT_MS);
        AccessibilityInfo.isReduceTransparencyEnabled().then(
            (value) => {
                if (active) setReduceTransparency((current) => current ?? value);
            },
            settleSolid,
        );
        const subscription = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduceTransparency);
        return () => {
            active = false;
            clearTimeout(timeout);
            subscription.remove();
        };
    }, [capable]);
    const support = { platform: Platform.OS, ...availability, reduceTransparency };
    const glass = drawsGlass(support);
    const pending = glassPending(support);
    const value = useMemo<IGlassState>(() => ({ glass, pending }), [glass, pending]);
    return <GlassContext.Provider value={value}>{children}</GlassContext.Provider>;
}

/** Whether this device draws Liquid Glass right now (follows Reduce Transparency; false until known). */
export function useLiquidGlass(): boolean {
    return useContext(GlassContext).glass;
}

/** Whether the glass decision still waits for Reduce Transparency: the app holds its first screen meanwhile. */
export function useGlassPending(): boolean {
    return useContext(GlassContext).pending;
}

export interface IGlassSurfaceProps {
    /** From `useLiquidGlass()` of the owner, which also adapts its content to glass. */
    glass: boolean;
    style?: StyleProp<ViewStyle>;
    /** The solid surface without glass. */
    fallbackColor?: string;
    /** Interactive glass (controls): it reacts to touches. Fixed per mount, UIKit rebuilds the effect on a change. */
    interactive?: boolean;
    /** Tint of the glass instead of the dark `colors.glassTint` (a coloured, filled control). */
    tintColor?: string;
    children?: ReactNode;
}

/**
 * A dark glass surface: regular glass in the dark scheme with the dark tint (`colors.glassTint`),
 * so white text and icons on it stay readable; without glass a view in `fallbackColor`.
 */
export function GlassSurface({ glass, style, fallbackColor = colors.surface, interactive = false, tintColor = colors.glassTint, children }: IGlassSurfaceProps) {
    if (glass) {
        return (
            <GlassView style={style} glassEffectStyle="regular" colorScheme="dark" tintColor={tintColor} isInteractive={interactive}>
                {children}
            </GlassView>
        );
    }
    return <View style={[style, { backgroundColor: fallbackColor }]}>{children}</View>;
}
