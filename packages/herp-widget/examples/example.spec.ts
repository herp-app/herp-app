import type { ComponentType } from "react";
import type { InputWidgetProps, DisplayWidgetProps } from "herp-widget";
import type * as Widget from "herp-widget";
import type { HerpWidgetRuntime } from "../src/contract.js";
import type * as Bundle from "./widgets.js";
import type { PriceDocument, PriceWidgetConfiguration } from "./documentInput.js";
import { HERP_WIDGET_API_VERSION, apiMajor } from "../src/version.js";
import type { PluginOption } from "vite";
import { WIDGET_EXTERNALS, deepImportError, defineWidgetConfig } from "../src/vite.js";
import { HERP_SHARED_MODULES } from "../src/shared.js";

/**
 * @file Specs of the example widget bundle and the widget build preset: the bundle's exports and
 * API version, the declarations of the runtime, the shared modules left external, and the
 * deep-import guards.
 */

/**
 * The example bundle must satisfy what the host loads: a component per named export and the
 * widget API version next to them. These checks run at type level; a mismatch fails `tsc`.
 */
type InputExport = typeof Bundle.priceInput extends ComponentType<InputWidgetProps<PriceDocument, PriceWidgetConfiguration>> ? true : never;
type DisplayExport = typeof Bundle.priceDisplay extends ComponentType<DisplayWidgetProps<PriceDocument | null>> ? true : never;
type VersionExport = typeof Bundle.widgetApiVersion extends string ? true : never;

const inputExportIsComponent: InputExport = true;
const displayExportIsComponent: DisplayExport = true;
const versionIsExported: VersionExport = true;

/**
 * `herp-widget` must declare every member of the runtime contract, else a widget cannot import a
 * hook the host provides. A missing declaration fails `tsc` here.
 */
type MissingDeclarations = Exclude<keyof HerpWidgetRuntime, keyof typeof Widget>;
const everyRuntimeMemberIsDeclared: [MissingDeclarations] extends [never] ? true : never = true;

describe("example widget bundle", () => {
    it("exports components and the widget API version", () => {
        expect(inputExportIsComponent).toBe(true);
        expect(displayExportIsComponent).toBe(true);
        expect(versionIsExported).toBe(true);
        expect(everyRuntimeMemberIsDeclared).toBe(true);
    });

    it("declares a semver widget API version", () => {
        expect(Number.isInteger(apiMajor(HERP_WIDGET_API_VERSION))).toBe(true);
    });

    it("keeps every shared module external in a widget build", () => {
        for (const module of HERP_SHARED_MODULES) {
            expect(WIDGET_EXTERNALS).toContain(module.specifier);
        }
        expect(WIDGET_EXTERNALS).not.toContain("@mui/icons-material");
        expect(WIDGET_EXTERNALS).toContain("herp-ui");
        expect(WIDGET_EXTERNALS).toContain("herp-times");
    });
});

/** The names of the plugins in a (possibly nested) plugin list. */
function pluginNames(options: ReadonlyArray<PluginOption>): string[] {
    return options.flatMap((option) => {
        if (Array.isArray(option)) return pluginNames(option);
        if (option && typeof option === "object" && "name" in option) return [option.name];
        return [];
    });
}

describe("widget build preset", () => {
    it("leaves herp-ui a bare import but not its subpaths", () => {
        const external = defineWidgetConfig({ entry: "src/widget.tsx", outDir: "build" }).build?.rollupOptions?.external;
        if (typeof external !== "function") throw new Error("external is no longer a function");
        expect(external("herp-ui", undefined, false)).toBe(true);
        expect(external("herp-ui/tokens", undefined, false)).toBe(false);
    });

    it("runs both deep-import guards", () => {
        const plugins = defineWidgetConfig({ entry: "src/widget.tsx", outDir: "build" }).plugins ?? [];
        expect(pluginNames(plugins)).toEqual(expect.arrayContaining([
            "herp-widget:mui-deep-import-guard",
            "herp-widget:herp-ui-deep-import-guard",
        ]));
    });

    it("refuses herp-ui subpaths except its stylesheet", () => {
        expect(deepImportError("herp-ui")).toBeUndefined();
        expect(deepImportError("herp-ui/styles.css")).toBeUndefined();
        expect(deepImportError("herp-ui/tokens")).toContain('Import from "herp-ui"');
        expect(deepImportError("herp-ui/lib/index.js")).toContain("second copy of herp-ui");
        expect(deepImportError("herp-ui/styles.css.map")).toBeDefined();
        expect(deepImportError("herp-uix")).toBeUndefined();
    });

    it("still refuses MUI deep imports and allows the shared MUI subpaths", () => {
        expect(deepImportError("@mui/material/Button")).toContain("second copy of MUI");
        expect(deepImportError("@mui/system")).toBeDefined();
        expect(deepImportError("@mui/material")).toBeUndefined();
        expect(deepImportError("@mui/material/styles")).toBeUndefined();
        expect(deepImportError("@mui/material/utils")).toBeUndefined();
        expect(deepImportError("@mui/icons-material/Add")).toBeUndefined();
    });
});
