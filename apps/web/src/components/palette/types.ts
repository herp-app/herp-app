import type { ReactNode } from "react";
import type { IMenu, IValues } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";

/**
 * @file The types of the search palette: an item, the shared services a source gets, a source (with
 * whether it answers an empty search or a slash command, and what it reads ahead when the palette
 * opens) and its answer, and a panel a chosen item opens inside the palette in place of the result
 * list.
 */

/** What the palette hands a panel it shows: whether it can be seen, and the signals to the host. */
export interface PalettePanelHost {
    /** False while the palette is closed and the panel waits mounted but hidden. */
    visible: boolean;
    /** When the item that opened the panel was chosen (ms); a new value means it was chosen again. */
    openedAt: number;
    /** There is something new: while the palette is closed its trigger shows a dot. */
    notify: () => void;
    /** Close the panel and go back to the search. The panel is unmounted. */
    close: () => void;
    /** Close the palette and keep the panel mounted, hidden, as when the user closes the palette. */
    hide: () => void;
}

/**
 * A panel a chosen item opens inside the palette, in place of the result list. It stays mounted
 * while the palette is closed, until the user goes back to the search or the panel closes itself.
 */
export interface PalettePanel {
    /** What is open, e.g. the id of an app's palette entry. */
    id: string;
    /** The heading above the panel, already translated. */
    title: string;
    /** Material icon name shown before the title. */
    iconName?: string;
    /** Renders the panel's content. */
    render: (host: PalettePanelHost) => ReactNode;
    /** When the item was chosen; the palette sets it on each choice. */
    openedAt?: number;
}

/** The group of the entries apps add to the palette; the chip "Apps" narrows the list to it. */
export const APPS_GROUP = "Apps";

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
    /** Run when the item is chosen. The palette closes afterwards. An item with a `panel` needs none. */
    execute?: () => void | Promise<void>;
    /** Opened when the item is chosen, in place of the result list; the palette stays open. */
    panel?: PalettePanel;
    /** The item's own weight, in place of its source's: higher lists higher (an app entry's weight). */
    weight?: number;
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
    /**
     * Where the source's items list, higher lists higher; default 0. The built-ins: calculator 900,
     * app entries 500 (each entry may bring its own, 0 to 800), navigation 400, records 300.
     */
    weight?: number;
    /**
     * Local source without network I/O (calculator, menu matching). Instant
     * sources run on every keystroke outside the palette's debounce and may
     * return their items synchronously; their results never wait for the
     * async sources. One that answers with a promise loses its rows of the
     * older text at once, until the new answer is there.
     */
    instant?: boolean;
    /**
     * Also asked for an empty search: its items are the whole list then (e.g. a row that leads back
     * to a panel). The other sources are not asked for an empty search.
     */
    emptyQuery?: boolean;
    /**
     * Answers a search that starts with `/` (a slash command). While the search starts with `/`,
     * only these sources are asked, so their commands are not drowned by other hits.
     */
    slashQuery?: boolean;
    /** Resolve items matching the query. Empty query may return []. Instant
     *  sources may return the array directly. */
    search: (query: string, ctx: PaletteCtx) => PaletteSourceAnswer | Promise<PaletteSourceAnswer>;
    /**
     * Called each time the palette opens, before its first search: a source may read ahead what
     * its answers are built from (into react-query's cache), so the first keystrokes find it there.
     * It returns at once and does not throw.
     */
    prepare?: (ctx: PaletteCtx) => void;
}
