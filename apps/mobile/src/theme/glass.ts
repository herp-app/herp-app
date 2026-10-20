/**
 * @file When the shell draws Liquid Glass (`GlassSurface`): only on iOS where expo-glass-effect
 * reports both the Liquid Glass components and the runtime glass API (some iOS 26 betas lack it and
 * crash), and not while the user asks to reduce transparency. Everything else keeps the solid dark
 * surfaces. Reduce Transparency is answered asynchronously; until it is known nothing is drawn as
 * glass and the app holds its first screen (`glassPending`), so no control or layout flips from
 * glass to solid after mounting. Pure module, no React Native import.
 */

export interface IGlassSupport {
    /** `Platform.OS`. */
    platform: string;
    /** `isLiquidGlassAvailable()`: the app runs with the Liquid Glass design (iOS 26+). */
    liquidGlassAvailable: boolean;
    /** `isGlassEffectAPIAvailable()`: the glass API exists at runtime on this device. */
    glassEffectAPIAvailable: boolean;
    /** Accessibility "Reduce Transparency" is on; `undefined` while the system has not answered yet. */
    reduceTransparency: boolean | undefined;
}

/** Whether this device could draw glass at all, Reduce Transparency aside. */
function glassCapable({ platform, liquidGlassAvailable, glassEffectAPIAvailable }: IGlassSupport): boolean {
    return platform === "ios" && liquidGlassAvailable && glassEffectAPIAvailable;
}

/** Whether surfaces are drawn as Liquid Glass instead of the solid dark fallback. */
export function drawsGlass(support: IGlassSupport): boolean {
    return glassCapable(support) && support.reduceTransparency === false;
}

/**
 * Whether the glass decision still waits for the Reduce Transparency answer: only on a device that
 * could draw glass. Everywhere else the solid surfaces are certain right away.
 */
export function glassPending(support: IGlassSupport): boolean {
    return glassCapable(support) && support.reduceTransparency === undefined;
}
