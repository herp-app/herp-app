/**
 * @file Helpers for colours people pick themselves (the colour field's free picker, e.g. a persona
 * colour): read a hex value, choose the more readable text colour on it (WCAG contrast), and derive
 * a translucent tint. The accent palette covers the preset keys; these cover everything else.
 */

/** Red, green, blue of `#rgb` or `#rrggbb`; `undefined` for anything else. */
export function parseHexColor(value: string): [number, number, number] | undefined {
    const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (!match) return undefined;
    const hex = match[1].length === 3 ? match[1].split("").map((digit) => digit + digit).join("") : match[1];
    return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number];
}

/** Relative luminance (WCAG 2) of an sRGB colour. */
function luminance([red, green, blue]: [number, number, number]): number {
    const channel = (value: number): number => {
        const normalised = value / 255;
        return normalised <= 0.03928 ? normalised / 12.92 : ((normalised + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** Text colours offered on a picked fill: the kit's white and its near-black text colour. */
const LIGHT_TEXT = "#ffffff";
const DARK_TEXT = "rgba(0, 0, 0, 0.87)";

/** The more readable of white and near-black text on a hex fill; near-black for unreadable input. */
export function contrastTextColor(fill: string): string {
    const rgb = parseHexColor(fill);
    if (!rgb) return DARK_TEXT;
    const fillLuminance = luminance(rgb);
    const onWhite = 1.05 / (fillLuminance + 0.05);
    // Near-black at 87% on the fill is close to the fill blended with black; 0.87 alpha ≈ luminance 0.02.
    const onDark = (fillLuminance + 0.05) / (0.02 + 0.05);
    return onWhite >= onDark ? LIGHT_TEXT : DARK_TEXT;
}

/** The fill as `rgba()` at the given opacity (a tint behind text); `undefined` for non-hex input. */
export function tintColor(fill: string, alpha: number): string | undefined {
    const rgb = parseHexColor(fill);
    return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : undefined;
}
