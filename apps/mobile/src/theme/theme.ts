/**
 * @file The shell's dark theme (plan §4), mirroring the web's `herpMobile` theme
 * (`apps/web/src/ui/themes/herpMobile.ts`): a black page, iOS-style grouped surfaces and the herp
 * primary, plus the tint and fill of the Liquid Glass surfaces. System font throughout. Pure module,
 * no React Native import.
 */

export const colors = Object.freeze({
    background: "#000000",
    /** Cards of the grouped lists, sheets. */
    surface: "#1C1C1E",
    /** Controls on a surface, pressed rows. */
    surfaceRaised: "#2C2C2E",
    separator: "#38383A",
    text: "#FFFFFF",
    textSecondary: "#8E8E93",
    textTertiary: "#636366",
    primary: "#73BBDC",
    /** Text on a primary button. */
    onPrimary: "#000000",
    success: "#34C759",
    warning: "#FF9F0A",
    error: "#FF453A",
    /** Dimmed backdrop behind sheets. */
    backdrop: "rgba(0,0,0,0.6)",
    /**
     * Tint of the Liquid Glass surfaces (iOS 26+, `GlassSurface`): the dark surface at half
     * strength, so white text and icons stay readable whatever shows through.
     */
    glassTint: "rgba(28,28,30,0.55)",
    /** Grouped rows on glass: iOS's tertiary fill instead of the solid raised surface. */
    glassFill: "rgba(118,118,128,0.24)",
});

export const spacing = Object.freeze({
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
});

export const radius = Object.freeze({
    sm: 8,
    md: 12,
    lg: 16,
    pill: 999,
});

export const font = Object.freeze({
    caption: 12,
    footnote: 13,
    body: 16,
    headline: 17,
    title: 22,
    largeTitle: 28,
});

/** Height of the iOS navigation bar above a WebView screen. */
export const IOS_BAR_HEIGHT = 44;
