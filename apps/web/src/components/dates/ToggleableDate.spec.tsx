import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of ToggleableDate in a display zone. The date, the tooltip and the fallback for a
 * bad format all show the moment in the display zone, never in the zone of the process. So run
 * this spec also under TZ=Europe/Berlin or TZ=Pacific/Auckland. The moment 2026-03-28T23:30Z is
 * the evening of the 28th in New York and already the 29th in Berlin and Auckland.
 */

/** Translated strings of the test. A key that is not here comes back as itself. */
const translations = vi.hoisted((): Record<string, string> => ({}));

vi.mock("../translation/Translation", () => {
    const translate = (text: string) => translations[text] ?? text;
    return {
        default: ({ children }: { children: ReactNode }) => <>{children}</>,
        t: translate,
        useT: () => translate,
    };
});

const { default: ToggleableDate } = await import("./ToggleableDate");
const { displayTimeZoneAtom } = await import("../../utils/displayTimeZone");

const MOMENT = new Date("2026-03-28T23:30:00.000Z");
const NEW_YORK = "America/New_York";
const BERLIN = "Europe/Berlin";

type Store = ReturnType<typeof createStore>;

/** Renders the date in the zone and gives its shown text, its tooltip and the store. */
function renderDate(element: ReactNode, zone: string = NEW_YORK): { text: () => string; tooltip: () => string; store: Store } {
    const store = createStore();
    store.set(displayTimeZoneAtom, zone);
    const { container } = render(<Provider store={store}>{element}</Provider>);
    // A text title of the herp-ui Tooltip becomes the aria-label of its trigger.
    const trigger = () => container.querySelector("[aria-label]");
    return {
        text: () => trigger()?.textContent ?? "",
        tooltip: () => trigger()?.getAttribute("aria-label") ?? "",
        store,
    };
}

beforeEach(() => {
    for (const key of Object.keys(translations)) delete translations[key];
});

afterEach(() => cleanup());

describe("<ToggleableDate> in the display zone", () => {
    it("shows the moment in the display zone", () => {
        expect(renderDate(<ToggleableDate date={MOMENT} />).text()).toBe("28.03.2026 19:30");
        cleanup();
        expect(renderDate(<ToggleableDate date={MOMENT} />, BERLIN).text()).toBe("29.03.2026 00:30");
    });

    it("shows the moment with seconds in the tooltip of the relative form", () => {
        expect(renderDate(<ToggleableDate date={MOMENT} defaultMode="relative" />).tooltip()).toBe("28.03.2026 19:30:00");
    });

    it("keeps the translated format with seconds in the tooltip, even with a given format", () => {
        expect(renderDate(<ToggleableDate date={MOMENT} format="HH:mm" defaultMode="relative" />).tooltip()).toBe("28.03.2026 19:30:00");
    });

    it("uses the given format in the zone", () => {
        expect(renderDate(<ToggleableDate date={MOMENT} format="HH:mm:ss" />).text()).toBe("19:30:00");
    });

    it("falls back to the default format in the zone for a bad format, not to the ISO text", () => {
        expect(renderDate(<ToggleableDate date={MOMENT} format="Q" />).text()).toBe("28.03.2026 19:30");
    });

    it("falls back to the default format in the zone for a bad translated format", () => {
        translations.dateTimeFormat = "Q";
        expect(renderDate(<ToggleableDate date={MOMENT} />).text()).toBe("28.03.2026 19:30");
        cleanup();
        expect(renderDate(<ToggleableDate date={MOMENT} defaultMode="relative" />).tooltip()).toBe("28.03.2026 19:30:00");
    });

    it("follows the translated format", () => {
        translations.dateTimeFormat = "yyyy-MM-dd HH:mm";
        expect(renderDate(<ToggleableDate date={MOMENT} />).text()).toBe("2026-03-28 19:30");
        cleanup();
        expect(renderDate(<ToggleableDate date={MOMENT} defaultMode="relative" />).tooltip()).toBe("2026-03-28 19:30:00");
    });

    it("shows the new zone at once when the display zone changes", () => {
        const { text, tooltip, store } = renderDate(<ToggleableDate date={MOMENT} defaultMode="relative" />);
        act(() => { store.set(displayTimeZoneAtom, BERLIN); });
        expect(tooltip()).toBe("29.03.2026 00:30:00");
        expect(text()).not.toBe("");
    });
});
