import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "fs";
import { join } from "path";
import type { IAppPaletteEntryConfiguration } from "herp-types";
import { isValidPaletteCommand, isValidWidgetEntry } from "herp-types/utils";
import { ASSISTANT_PALETTE_ENTRY, PANEL_BUNDLE_ROOT, registerAssistantPalette } from "./assistantPalette.js";

/**
 * @file Specs of the assistant's entry in the search palette: it travels with the app's
 * registration, names a bundle path the core accepts, and the app serves the folder the widget
 * build writes the panel bundle to, under the UI root path the entry names.
 */

describe("the assistant's palette entry", () => {

    it("is \"Ask the assistant\" with an icon, the command /ask and a bundle path the core accepts", () => {
        expect(ASSISTANT_PALETTE_ENTRY).toMatchObject({ name: "ask", label: "Ask the assistant", entry: "widgets/palette.js", command: "ask" });
        expect(isValidPaletteCommand(ASSISTANT_PALETTE_ENTRY.command ?? "")).toBe(true);
        expect(ASSISTANT_PALETTE_ENTRY.icon).toMatch(/^[a-z_]+$/);
        expect(isValidWidgetEntry(ASSISTANT_PALETTE_ENTRY.entry)).toBe(true);
    });

    it("is registered, and the folder of the panel bundle is served under /widgets", async () => {
        const entries: IAppPaletteEntryConfiguration[] = [];
        const served: Array<{ root: string; prefix?: string }> = [];

        await registerAssistantPalette({
            paletteEntry: (entry) => { entries.push(entry); },
            static: async (options) => { served.push(options); },
        });

        expect(entries).toEqual([ASSISTANT_PALETTE_ENTRY]);
        expect(served).toEqual([{ root: PANEL_BUNDLE_ROOT }]);
    });

    it("points to the bundle the widget build writes", () => {
        const config = readFileSync(join(process.cwd(), "vite.widgets.config.ts"), "utf8");

        expect(config).toContain(`outDir: "${PANEL_BUNDLE_ROOT}"`);
        expect(config).toMatch(/palette:\s*"src\/widgets\/palette\.tsx"/);
    });

    it("is wired in the app's entry before the app starts", () => {
        const index = readFileSync(join(process.cwd(), "src", "index.ts"), "utf8");

        expect(index.indexOf("await registerAssistantPalette(app)")).toBeGreaterThan(-1);
        expect(index.indexOf("await registerAssistantPalette(app)")).toBeLessThan(index.indexOf("app.app.start()"));
    });
});
