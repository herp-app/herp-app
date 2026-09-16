import type { ComponentType } from "react";
import type { InputWidgetProps, DisplayWidgetProps } from "herp-widget";
import type * as Bundle from "./widgets.js";
import type { PriceDocument, PriceWidgetConfiguration } from "./documentInput.js";
import { HERP_WIDGET_API_VERSION, apiMajor } from "../src/version.js";
import { WIDGET_EXTERNALS } from "../src/vite.js";
import { HERP_SHARED_MODULES } from "../src/shared.js";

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

describe("example widget bundle", () => {
    it("exports components and the widget API version", () => {
        expect(inputExportIsComponent).toBe(true);
        expect(displayExportIsComponent).toBe(true);
        expect(versionIsExported).toBe(true);
    });

    it("declares a semver widget API version", () => {
        expect(Number.isInteger(apiMajor(HERP_WIDGET_API_VERSION))).toBe(true);
    });

    it("keeps every shared module external in a widget build", () => {
        for (const module of HERP_SHARED_MODULES) {
            expect(WIDGET_EXTERNALS).toContain(module.specifier);
        }
        expect(WIDGET_EXTERNALS).not.toContain("@mui/icons-material");
    });
});
