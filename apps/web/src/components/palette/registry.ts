import type { PaletteSource } from "./types";

/**
 * @file Global registry of command-palette sources. A feature plugs into the palette
 * by calling {@link registerPaletteSource} from its module (built-in sources do
 * this on import via `./sources`). The palette reads {@link getPaletteSources},
 * ordered by weight, the highest first.
 */
const sources: PaletteSource[] = [];

/** Register a source (idempotent by id). */
export function registerPaletteSource(source: PaletteSource): void {
    const existing = sources.findIndex((s) => s.id === source.id);
    if (existing >= 0) {
        sources[existing] = source;
    } else {
        sources.push(source);
    }
}

/** All registered sources, by weight, the highest first (then registration order). */
export function getPaletteSources(): PaletteSource[] {
    return [...sources].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
}
