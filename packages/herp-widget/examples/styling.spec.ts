import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { defineWidgetConfig } from "../src/vite.js";

/**
 * @file Specs of how a widget styles itself: `defineWidgetConfig` bundles every CSS Module the
 * widget imports into its JS (no CSS file is left that the host would never load), scopes its class
 * names to the app, puts the CSS into the `herp.widgets` layer after the kit, and refuses global
 * CSS, which would style the whole host. The fixtures are real builds of examples/styling.
 */

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDirs: string[] = [];

/** Builds one fixture entry as a widget and returns the output folder. */
async function buildWidget(entry: string): Promise<string> {
    const outDir = mkdtempSync(join(tmpdir(), "herp-widget-styling-"));
    outDirs.push(outDir);
    await build({ ...defineWidgetConfig({ entry: { widget: entry }, outDir }), root: PACKAGE_ROOT, configFile: false, logLevel: "silent" });
    return outDir;
}

/** Every file below a folder, relative to it. */
function filesOf(dir: string, prefix = ""): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? filesOf(path, `${prefix}${name}/`) : [`${prefix}${name}`];
    });
}

afterAll(() => {
    for (const dir of outDirs) rmSync(dir, { recursive: true, force: true });
});

describe("widget styling", () => {
    it("bundles a CSS Module into the widget: scoped to the app, in the widgets layer, no CSS file left", async () => {
        const outDir = await buildWidget("examples/styling/styledWidget.tsx");
        expect(filesOf(outDir).filter((file) => file.endsWith(".css"))).toEqual([]);

        const js = readFileSync(join(outDir, "widget.js"), "utf8");
        expect(js).toContain("@layer herp.widgets");
        expect(js).toContain("var(--herp-space-2)");
        // The class names carry the app (here the package) name, so two apps never share one.
        expect(js).toMatch(/herp-widget_grid_[\w-]{5}/);
    }, 60_000);

    it("refuses global CSS, which would style the whole host", async () => {
        await expect(buildWidget("examples/styling/globalCssWidget.tsx")).rejects.toThrow(/global CSS/);
    }, 60_000);
});
