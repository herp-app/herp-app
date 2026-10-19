/**
 * @file Card colours of the home screen. A mobile trigger's `color` is what the web's colour widget
 * stores (`FieldStringColor`): a hex value, `primary` / `secondary`, or an MUI palette key that the
 * web renders with its shade 500. Pure module, no React Native import.
 */

/** Colour of a card without (or with an unreadable) colour — the web's `grey[400]`. */
export const CARD_COLOR_FALLBACK = "#BDBDBD";

export const TEXT_ON_LIGHT = "#000000";
export const TEXT_ON_DARK = "#FFFFFF";

/** `primary` / `secondary` of the web's dark theme (`herpDark`), the MUI hues at shade 500. */
export const CARD_PALETTE: Readonly<Record<string, string>> = Object.freeze({
    primary: "#73BBDC",
    secondary: "#328DC5",
    red: "#F44336",
    pink: "#E91E63",
    purple: "#9C27B0",
    deepPurple: "#673AB7",
    indigo: "#3F51B5",
    blue: "#2196F3",
    lightBlue: "#03A9F4",
    cyan: "#00BCD4",
    teal: "#009688",
    green: "#4CAF50",
    lightGreen: "#8BC34A",
    lime: "#CDDC39",
    yellow: "#FFEB3B",
    amber: "#FFC107",
    orange: "#FF9800",
    deepOrange: "#FF5722",
    brown: "#795548",
    grey: "#9E9E9E",
    blueGrey: "#607D8B",
});

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** `#RRGGBB` (upper case) for a `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` value; alpha is dropped. */
export function normalizeHex(value: string): string | undefined {
    const hex = value.trim();
    if (!HEX.test(hex)) return undefined;
    const digits = hex.slice(1);
    const rgb = digits.length <= 4
        ? digits.slice(0, 3).split("").map((digit) => digit + digit).join("")
        : digits.slice(0, 6);
    return `#${rgb.toUpperCase()}`;
}

/** The card's background as `#RRGGBB`; empty, unknown and malformed values fall back to grey. */
export function resolveCardColor(color: string | null | undefined): string {
    if (typeof color !== "string") return CARD_COLOR_FALLBACK;
    const trimmed = color.trim();
    if (trimmed.length === 0) return CARD_COLOR_FALLBACK;
    if (trimmed.startsWith("#")) return normalizeHex(trimmed) ?? CARD_COLOR_FALLBACK;
    return Object.prototype.hasOwnProperty.call(CARD_PALETTE, trimmed) ? CARD_PALETTE[trimmed]! : CARD_COLOR_FALLBACK;
}

function channel(value: number): number {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 = black, 1 = white) of a hex colour; undefined when it is no hex. */
export function relativeLuminance(hex: string): number | undefined {
    const normalized = normalizeHex(hex);
    if (!normalized) return undefined;
    const r = parseInt(normalized.slice(1, 3), 16);
    const g = parseInt(normalized.slice(3, 5), 16);
    const b = parseInt(normalized.slice(5, 7), 16);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** White or black, whichever has the higher WCAG contrast on `background`. */
export function textColorOn(background: string): typeof TEXT_ON_LIGHT | typeof TEXT_ON_DARK {
    const luminance = relativeLuminance(background) ?? relativeLuminance(CARD_COLOR_FALLBACK)!;
    const contrastWithWhite = 1.05 / (luminance + 0.05);
    const contrastWithBlack = (luminance + 0.05) / 0.05;
    return contrastWithBlack >= contrastWithWhite ? TEXT_ON_LIGHT : TEXT_ON_DARK;
}

/** Background and text colour of a card in one step. */
export function cardColors(color: string | null | undefined): { background: string; text: string } {
    const background = resolveCardColor(color);
    return { background, text: textColorOn(background) };
}
