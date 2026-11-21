/**
 * @file The accent palette's colour keys and how the other MUI colour names configurations may hold
 * map onto them. The palette itself lives in the tokens (`color.accent.<key>.fill | onFill | tint`);
 * components set `data-accent="<key>"` and read the matching custom properties. Personas, avatars,
 * chips and badges share it, and the colour field offers these keys as presets. Freely picked colours
 * stay possible (designer, 2026-11-06); utils/color.ts handles those.
 */

/** The ten accent keys of the palette (named like MUI's colours, so yml values stay valid). */
export type AccentColor =
    | "primary" | "secondary" | "indigo" | "teal" | "green"
    | "amber" | "red" | "pink" | "brown" | "grey";

export const ACCENT_COLORS: ReadonlyArray<AccentColor> = [
    "primary", "secondary", "indigo", "teal", "green", "amber", "red", "pink", "brown", "grey",
];

/** MUI colour names outside the palette and the accent each one shows as. */
export const ACCENT_ALIASES: Readonly<Record<string, AccentColor>> = {
    blue: "primary",
    lightBlue: "primary",
    cyan: "teal",
    purple: "secondary",
    deepPurple: "secondary",
    lightGreen: "green",
    lime: "green",
    yellow: "amber",
    orange: "amber",
    deepOrange: "red",
    blueGrey: "grey",
};

/**
 * The accent for a colour key from configuration: a palette key as is, another MUI colour name via
 * its alias, anything else (a hex value, an unknown name, nothing) `undefined`. Own keys only, so a
 * name an object inherits ("constructor", "toString") is no colour.
 */
export function resolveAccentColor(key: string | null | undefined): AccentColor | undefined {
    if (!key) return undefined;
    if ((ACCENT_COLORS as ReadonlyArray<string>).includes(key)) return key as AccentColor;
    return Object.hasOwn(ACCENT_ALIASES, key) ? ACCENT_ALIASES[key] : undefined;
}
