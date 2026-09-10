import type { IMenu, IValues } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";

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
    /** Content type key `bundle__entity` (records only) — used for the type filter chips. */
    type?: string;
    /** Display hid to render this row through (records only). Falls back to `label` when unset. */
    displayId?: string;
    /** Hydrated (masked) content values, passed to the display when `displayId` is set. */
    values?: IValues;
    /** Run when the item is chosen. The palette closes afterwards. */
    execute: () => void | Promise<void>;
}

/**
 * Shared services a source may use, built once by the palette and passed to
 * every source's `search`. Keeps sources free of React hooks so they can live
 * in their own feature module and self-register.
 */
export interface PaletteCtx {
    /** All loaded menus (for navigation / action matching). */
    menus: IMenu[];
    /** Navigate to a menu (optionally with a content item). */
    go: (menu: IMenu, item?: { _hid: string }) => void;
    /** Open a content document by its hid (resolves its default view). */
    goToContent: (contentId: string) => void | Promise<void>;
    /** react-query client for cached fetches (e.g. hydrating records). */
    queryClient: QueryClient;
    /** Active type filter (`bundle__entity` keys): only these types are wanted. Unset = every type. */
    types?: string[];
}

/**
 * A source's answer with extras beyond the items: `typeCounts` reports how
 * many hits every content type (`bundle__entity`) has in total — the palette
 * builds its type chips from it. Sources without extras return the items array.
 */
export interface PaletteSearchResult {
    items: PaletteItem[];
    typeCounts?: Record<string, number>;
}

export type PaletteSourceAnswer = PaletteItem[] | PaletteSearchResult;

/** A provider of palette items for a given query. A feature registers one via
 *  `registerPaletteSource` to appear in the palette. */
export interface PaletteSource {
    id: string;
    /** Lower numbers list first. Default 100. */
    priority?: number;
    /**
     * Local source without network I/O (calculator, menu matching). Instant
     * sources run on every keystroke outside the palette's debounce and may
     * return their items synchronously; their results never wait for the
     * async sources.
     */
    instant?: boolean;
    /** Resolve items matching the query. Empty query may return []. Instant
     *  sources may return the array directly. */
    search: (query: string, ctx: PaletteCtx) => PaletteSourceAnswer | Promise<PaletteSourceAnswer>;
}
