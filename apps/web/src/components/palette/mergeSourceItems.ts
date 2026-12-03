import type { PaletteItem, PaletteSearchResult, PaletteSource, PaletteSourceAnswer } from "./types";

/**
 * @file The palette's results per source and the list it renders from them: one slot per source,
 * replaced on every answer, flattened by weight (an item's own, else its source's).
 */

/** Bring a source's answer into the object form (a bare items array carries no extras). */
export function normalizeSourceAnswer(answer: PaletteSourceAnswer): PaletteSearchResult {
    return Array.isArray(answer) ? { items: answer } : answer;
}

/** Palette results keyed by the source that produced them. */
export type ItemsBySource = Readonly<Record<string, PaletteItem[]>>;

/**
 * Replace one source's items in the per-source result map. Each source owns
 * exactly one slot, so a late answer of the same source swaps its previous
 * items instead of appending duplicates; an empty answer removes the slot.
 */
export function mergeSourceItems(prev: ItemsBySource, sourceId: string, items: PaletteItem[]): ItemsBySource {
    if (items.length === 0) {
        if (!(sourceId in prev)) {
            return prev;
        }
        const { [sourceId]: _dropped, ...rest } = prev;
        return rest;
    }
    return { ...prev, [sourceId]: items };
}

/**
 * Flatten the per-source map into the list the palette renders, by weight, the highest first: an
 * item's own weight, else its source's (`sources` is already sorted by the registry). Ties keep the
 * source order and each source's own item order. Items of a source that is no longer registered
 * come last, in insertion order.
 */
export function flattenBySource(bySource: ItemsBySource, sources: readonly PaletteSource[]): PaletteItem[] {
    const known = new Set<string>();
    const weighted: Array<{ item: PaletteItem; weight: number }> = [];
    for (const source of sources) {
        known.add(source.id);
        for (const item of bySource[source.id] ?? []) {
            weighted.push({ item, weight: item.weight ?? source.weight ?? 0 });
        }
    }
    // A stable sort: ties stay in source and item order.
    const result = weighted.sort((a, b) => b.weight - a.weight).map(({ item }) => item);
    for (const [id, items] of Object.entries(bySource)) {
        if (!known.has(id)) {
            result.push(...items);
        }
    }
    return result;
}
