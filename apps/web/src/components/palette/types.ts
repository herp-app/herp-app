import type { IValues } from "herp-types";

/** A single selectable entry in the command palette. */
export interface PaletteItem {
    /** Stable unique id. */
    id: string;
    /** Primary text shown to the user. */
    label: string;
    /** Secondary text (e.g. the content type or "Navigation"). */
    sublabel?: string;
    /** Material/FontAwesome icon name (navigation items). */
    iconName?: string;
    /** Group heading this item is listed under. */
    group: string;
    /** Content type key (records only) — used for the type filter badges. */
    type?: string;
    /** Display hid to render this row through (records only). Falls back to `label` when unset. */
    displayId?: string;
    /** Hydrated (masked) content values, passed to the display when `displayId` is set. */
    values?: IValues;
    /** Run when the item is chosen. The palette closes afterwards. */
    execute: () => void | Promise<void>;
}

/** A provider of palette items for a given query. */
export interface PaletteSource {
    id: string;
    /** Resolve items matching the query. Empty query may return []. */
    search: (query: string) => Promise<PaletteItem[]>;
}
