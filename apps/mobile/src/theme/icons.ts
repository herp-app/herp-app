/**
 * @file Card icons. herp stores Material icon ligature names (`shopping_cart`), `@expo/vector-icons`
 * `MaterialIcons` names them with dashes (`shopping-cart`). The glyph map is injected so this
 * module stays free of React Native imports: pass `MaterialIcons.glyphMap`.
 */

/** Icon of a card without (or with an unknown) icon. */
export const CARD_ICON_FALLBACK = "play-arrow";

/** The vector-icons name for a stored Material icon name, without checking that it exists. */
export function toVectorIconName(name: string): string {
    return name.trim().toLowerCase().replace(/[_\s]+/g, "-");
}

/**
 * The `MaterialIcons` name to render for a stored icon: the converted name when the glyph map
 * has it, otherwise `fallback` (default `play-arrow`).
 */
export function resolveMaterialIcon<G extends string>(
    name: string | null | undefined,
    glyphMap: Readonly<Partial<Record<G, number | string>>>,
    fallback: G = CARD_ICON_FALLBACK as G,
): G {
    if (typeof name !== "string" || name.trim().length === 0) return fallback;
    const candidate = toVectorIconName(name);
    return Object.prototype.hasOwnProperty.call(glyphMap, candidate) ? candidate as G : fallback;
}
