/**
 * @file The colour values herp stores for chips, badges, swatches and markers: one of the ten herp-ui
 * colours, one of the four semantic names, or a hex `#rrggbb`. The colour picker offers the ten
 * colours, a free hex is possible too. The core and the web check every stored colour with
 * `isColorValue`. Before a check, `toColorValue` turns an older MUI colour name into its herp-ui
 * colour, so values stored before the herp-ui colours keep working (deprecated, see
 * `LEGACY_COLOR_ALIASES`).
 */

/** The ten herp-ui colours, the same keys as `ACCENT_COLORS` of the herp-ui kit (a web spec checks this). */
export const COLOR_ACCENT_NAMES = ["primary", "secondary", "indigo", "teal", "green", "amber", "red", "pink", "brown", "grey"] as const;

/** One of the ten herp-ui colours. */
export type ColorAccentName = typeof COLOR_ACCENT_NAMES[number];

/** The semantic names a colour may use. herp-ui shows them as primary, green, amber and red. */
export const COLOR_SEMANTIC_NAMES = ["info", "success", "warning", "error"] as const;

/** One of the four semantic names. */
export type ColorSemanticName = typeof COLOR_SEMANTIC_NAMES[number];

/**
 * The older MUI colour names that are no herp-ui colour, each with the herp-ui colour it becomes.
 * The same map as `ACCENT_ALIASES` of the herp-ui kit (a web spec checks this).
 *
 * @deprecated Only for colours stored before the herp-ui colours (herp 0.14.0). Remove it, and the
 * rewrite in `toColorValue`, once the stored values of all instances are migrated.
 */
export const LEGACY_COLOR_ALIASES: Readonly<Record<string, ColorAccentName>> = {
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

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const NAMED_COLORS: ReadonlySet<string> = new Set<string>([...COLOR_ACCENT_NAMES, ...COLOR_SEMANTIC_NAMES]);

/** True for a colour herp stores: a herp-ui colour, a semantic name or `#rrggbb`. */
export function isColorValue(value: unknown): value is string {
    return typeof value === "string" && (HEX_COLOR.test(value) || NAMED_COLORS.has(value));
}

/**
 * The value in its current form: an older MUI colour name becomes its herp-ui colour, every other
 * value stays as it is. Check the result with `isColorValue`.
 */
export function toColorValue(value: unknown): unknown {
    if (typeof value === "string" && Object.hasOwn(LEGACY_COLOR_ALIASES, value)) {
        return LEGACY_COLOR_ALIASES[value];
    }
    return value;
}
