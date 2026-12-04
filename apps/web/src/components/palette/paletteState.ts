import { atom } from "jotai";
import { paletteOpenAtom } from "../../app/AppContext";
import type { PalettePanel } from "./types";

/**
 * @file The state of the search palette beyond open and closed (pattern S, global singletons): the
 * panel it shows in place of the results, and the mark that a panel has something new while the
 * palette is closed. The trigger in the app bar reads the mark, the palette sets and clears it.
 */

/** The panel the palette shows, or null for the search. It outlives a closed palette. */
export const palettePanelAtom = atom<PalettePanel | null>(null);
palettePanelAtom.debugLabel = "Palette:panel";

/** A panel had something new while the palette was closed. Opening the palette clears it. */
export const paletteNewsAtom = atom<boolean>(false);
paletteNewsAtom.debugLabel = "Palette:news";

/** What a panel's `notify` sets: the mark, only while the palette is closed. */
export const notifyPaletteAtom = atom(null, (get, set) => {
    if (!get(paletteOpenAtom)) {
        set(paletteNewsAtom, true);
    }
});
notifyPaletteAtom.debugLabel = "Palette:notify";
