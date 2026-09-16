import { vi } from "vitest";
import { HERP_WIDGET_API_VERSION } from "herp-widget/version";
import { AppWidgetLoadError, createAppWidgetLoader, isTrustedWidgetUrl } from "./loadAppWidgetModule";

const URL = "/apps/pricing-herp-app/ui/widgets/price.js";
const Widget = () => null;
const Named = () => null;

function importerOf(module: Record<string, unknown>) {
    return vi.fn(async (_url: string) => module);
}

async function kindOf(promise: Promise<unknown>): Promise<string> {
    try {
        await promise;
        return "resolved";
    } catch (e) {
        return e instanceof AppWidgetLoadError ? e.kind : "other";
    }
}

describe("loadAppWidgetModule", () => {
    it("loads the default export and reads the module flags", async () => {
        const load = createAppWidgetLoader(importerOf({ default: Widget, widgetApiVersion: HERP_WIDGET_API_VERSION, hasDataInput: true }));
        const loaded = await load(URL);
        expect(loaded.Component).toBe(Widget);
        expect(loaded.hasDataInput).toBe(true);
        expect(loaded.rendersDocument).toBe(false);
        expect(loaded.widgetApiVersion).toBe(HERP_WIDGET_API_VERSION);
    });

    it("fetches a bundle once per url, whatever export is asked for", async () => {
        const importer = importerOf({ default: Widget, priceDisplay: Named });
        const load = createAppWidgetLoader(importer);
        expect((await load(URL)).Component).toBe(Widget);
        expect((await load(URL, "priceDisplay")).Component).toBe(Named);
        expect(importer).toHaveBeenCalledTimes(1);
    });

    it("accepts memo and forwardRef components, refuses everything else", async () => {
        const memoLike = { $$typeof: Symbol.for("react.memo"), type: Widget };
        const load = createAppWidgetLoader(importerOf({ default: memoLike, text: "not a component", flag: true }));
        expect((await load(URL)).Component).toBe(memoLike);
        expect(await kindOf(load(URL, "text"))).toBe("missingExport");
        expect(await kindOf(load(URL, "flag"))).toBe("missingExport");
        expect(await kindOf(load(URL, "absent"))).toBe("missingExport");
    });

    it("refuses a bundle built for another major of the widget API", async () => {
        const load = createAppWidgetLoader(importerOf({ default: Widget, widgetApiVersion: "99.0.0" }));
        expect(await kindOf(load(URL))).toBe("versionMismatch");
        const minor = createAppWidgetLoader(importerOf({ default: Widget, widgetApiVersion: "1.7.3" }));
        expect(await kindOf(minor(URL))).toBe("resolved");
    });

    it("forgets a failed fetch so the next mount retries", async () => {
        let attempts = 0;
        const importer = vi.fn(async (_url: string) => {
            attempts += 1;
            if (attempts === 1) throw new TypeError("Failed to fetch dynamically imported module");
            return { default: Widget };
        });
        const load = createAppWidgetLoader(importer);
        expect(await kindOf(load(URL))).toBe("network");
        expect((await load(URL)).Component).toBe(Widget);
        expect(importer).toHaveBeenCalledTimes(2);
    });

    it("only loads bundles served by an app through the core", async () => {
        const importer = importerOf({ default: Widget });
        const load = createAppWidgetLoader(importer);
        for (const url of ["https://evil.example/w.js", "/assets/x.js", "/apps/x/api/w.js", "//cdn/w.js"]) {
            expect(await kindOf(load(url))).toBe("untrustedUrl");
            expect(isTrustedWidgetUrl(url)).toBe(false);
        }
        expect(importer).not.toHaveBeenCalled();
        expect(isTrustedWidgetUrl(URL)).toBe(true);
    });
});
