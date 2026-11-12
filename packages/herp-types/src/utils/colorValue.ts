/**
 * @file The colour values a chip or badge accepts: a hex `#rrggbb`, a theme role (`primary`,
 * `secondary`) or a MUI colour name. The core checks stored colours with `isColorValue`, the web
 * turns them into a concrete hex.
 */

/** The theme roles a colour may name. */
export const COLOR_THEME_ROLES = ["primary", "secondary"] as const;

/** The MUI colour names a colour may name. The web takes the shade 500 of each. */
export const COLOR_PALETTE_NAMES = [
    "red", "pink", "purple", "deepPurple", "indigo", "blue", "lightBlue", "cyan", "teal", "green",
    "lightGreen", "lime", "yellow", "amber", "orange", "deepOrange", "brown", "grey", "blueGrey",
] as const;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const NAMED_COLORS: ReadonlySet<string> = new Set<string>([...COLOR_THEME_ROLES, ...COLOR_PALETTE_NAMES]);

/** True for a colour a chip or badge can show: `#rrggbb`, a theme role or a MUI colour name. */
export function isColorValue(value: unknown): value is string {
    return typeof value === "string" && (HEX_COLOR.test(value) || NAMED_COLORS.has(value));
}
