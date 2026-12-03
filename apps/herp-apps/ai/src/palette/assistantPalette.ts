import type { IAppPaletteEntryConfiguration } from "herp-types";

/**
 * @file The assistant's entry in the search palette (Cmd+K). While a user types, the palette lists
 * it as "Ask the assistant: <typed text>"; choosing it opens the panel bundle inside the palette
 * with the typed question. The command `ask` lists it after a slash: `/ask` alone opens the kept
 * conversation, `/ask text` asks. The entry travels with the app's registration, like the node, and the
 * app serves the folder the widget build (vite.widgets.config.ts) writes the bundle to. The core
 * reaches it as `/apps/<app>/ui/widgets/palette.js`. Only users with the read right on this app see
 * the entry.
 */

/** The folder the widget build writes the panel bundle to; served under the UI root's `/widgets`. */
export const PANEL_BUNDLE_ROOT = "build/ui/widgets";

export const ASSISTANT_PALETTE_ENTRY: IAppPaletteEntryConfiguration = {
    name: "ask",
    label: "Ask the assistant",
    description: "Answers with the data you may read",
    icon: "auto_awesome",
    command: "ask",
    entry: "widgets/palette.js",
};

/** The slice of the app the entry needs (mockable in specs). */
export interface IPaletteApp {
    paletteEntry(configuration: IAppPaletteEntryConfiguration): void;
    static(options: { root: string; prefix?: string }): Promise<void>;
}

/** Adds the entry to the registration and serves the panel bundle; called before the app starts. */
export async function registerAssistantPalette(app: IPaletteApp): Promise<void> {
    app.paletteEntry(ASSISTANT_PALETTE_ENTRY);
    await app.static({ root: PANEL_BUNDLE_ROOT });
}
