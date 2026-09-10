import type { PaletteItem, PaletteSearchResult, PaletteSource, PaletteSourceAnswer } from "./types";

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
 * Flatten the per-source map into the list the palette renders, in source
 * priority order (`sources` is already sorted by the registry). Items of a
 * source that is no longer registered are appended in insertion order.
 */
export function flattenBySource(bySource: ItemsBySource, sources: readonly PaletteSource[]): PaletteItem[] {
    const known = new Set<string>();
    const result: PaletteItem[] = [];
    for (const source of sources) {
        known.add(source.id);
        const items = bySource[source.id];
        if (items) {
            result.push(...items);
        }
    }
    for (const [id, items] of Object.entries(bySource)) {
        if (!known.has(id)) {
            result.push(...items);
        }
    }
    return result;
}
