// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import type { DisplayLabelMode, IDateRangeValue, IFieldDateRange } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the date range display widget: the range in the display zone and the user's
 * locale, an all-day value that never converts, the event zone in the tooltip when it differs and
 * the configured pattern. Run it also under TZ=America/Los_Angeles and TZ=Pacific/Auckland.
 */

/** Translated strings of the test. A key that is not here comes back as itself. */
const translations = vi.hoisted((): Record<string, string> => ({}));

vi.mock("../../../translation/Translation", () => {
    const translate = (text: string) => translations[text] ?? text;
    return {
        default: ({ children }: { children: ReactNode }) => <>{children}</>,
        t: translate,
        useT: () => translate,
    };
});

const { default: FieldDateRangeDefault } = await import("./FieldDateRangeDefault");
const { default: Widgets, getDisplayWidgetById } = await import("../index");
const { displayTimeZoneAtom } = await import("../../../../utils/displayTimeZone");
const { userAtom } = await import("../../../user/UserContext");

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";
const LOS_ANGELES = "America/Los_Angeles";
const AUCKLAND = "Pacific/Auckland";

const field = { _hid: "Field__dateRange.6b05f0000000000000000001", name: "range", label: "Booked period", fieldType: "dateRange" } as unknown as IFieldDateRange;

const TIMED: IDateRangeValue = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: BERLIN };
const ONE_DAY: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true };

type Store = ReturnType<typeof createStore>;
type WidgetProp = ComponentProps<typeof FieldDateRangeDefault>["widget"];

/** Renders the widget in the zone for a German user and gives its text, its tooltip and the store. */
function renderRange(value: IDateRangeValue | undefined, zone: string, format?: string, displayLabel?: DisplayLabelMode): { text: () => string; tooltip: () => string | null; label: () => boolean; store: Store } {
    const store = createStore();
    store.set(displayTimeZoneAtom, zone);
    store.set(userAtom, { ...store.get(userAtom), language: "de" });
    const widget = { _hid: "FieldWidget.6b05f0000000000000000002", configuration: { format, displayLabel } } as unknown as WidgetProp;
    const { container } = render(<Provider store={store}>
        <FieldDateRangeDefault value={value} field={field} display={{ _hid: "" }} widget={widget} />
    </Provider>);
    const range = () => container.querySelector("[data-date-range]");
    return {
        text: () => range()?.textContent ?? "",
        // A text title of the herp-ui Tooltip becomes the aria-label of its trigger.
        tooltip: () => range()?.getAttribute("aria-label") ?? null,
        // the label is the only place the field label text shows up
        label: () => container.textContent?.includes(field.label) ?? false,
        store,
    };
}

beforeEach(() => {
    for (const key of Object.keys(translations)) delete translations[key];
});

afterEach(() => cleanup());

describe("<FieldDateRangeDefault>", () => {
    it("shows a timed range in the display zone, shortened on the same day", () => {
        expect(renderRange(TIMED, BERLIN).text()).toBe("24.11.2026, 09:00–10:30 Uhr");
        cleanup();
        expect(renderRange(TIMED, NEW_YORK).text()).toBe("24.11.2026, 03:00–04:30 Uhr");
    });

    it("shows the event zone in the tooltip only when it differs", () => {
        expect(renderRange(TIMED, NEW_YORK).tooltip()).toBe("24.11.2026, 09:00–10:30 Uhr (Europe/Berlin)");
        cleanup();
        expect(renderRange(TIMED, BERLIN).tooltip()).toBeNull();
    });

    it("never converts an all-day value", () => {
        for (const zone of [LOS_ANGELES, AUCKLAND]) {
            const shown = renderRange(ONE_DAY, zone);
            expect(shown.text()).toBe("24.11.2026");
            expect(shown.tooltip()).toBeNull();
            cleanup();
        }
    });

    it("uses the configured pattern, and its date part for an all-day value", () => {
        expect(renderRange(TIMED, NEW_YORK, "dd.MM.yyyy HH:mm").text()).toBe("24.11.2026 03:00 – 24.11.2026 04:30");
        cleanup();
        const days = { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true };
        expect(renderRange(days, LOS_ANGELES, "dd.MM.yyyy HH:mm").text()).toBe("24.11.2026 – 26.11.2026");
    });

    it("takes the translated date format when the pattern has no date part", () => {
        translations.dateInputFormat = "yyyy-MM-dd";
        const days = { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true };
        expect(renderRange(days, BERLIN, "HH:mm").text()).toBe("2026-11-24 – 2026-11-26");
    });

    it("shows the new zone at once when the display zone changes", () => {
        const { text, tooltip, store } = renderRange(TIMED, BERLIN);
        act(() => { store.set(displayTimeZoneAtom, NEW_YORK); });
        expect(text()).toBe("24.11.2026, 03:00–04:30 Uhr");
        expect(tooltip()).toBe("24.11.2026, 09:00–10:30 Uhr (Europe/Berlin)");
    });

    it("shows nothing without a value", () => {
        expect(renderRange(undefined, BERLIN).text()).toBe("");
    });

    it("hides the label of an empty value in a mode that hides it", () => {
        expect(renderRange(TIMED, BERLIN, undefined, "aboveHide").label()).toBe(true);
        cleanup();
        expect(renderRange(undefined, BERLIN, undefined, "aboveHide").label()).toBe(false);
        cleanup();
        expect(renderRange(undefined, BERLIN, undefined, "inlineHide").label()).toBe(false);
    });

    it("is the default widget of the field type and of its widget type hid", () => {
        expect(Widgets.FieldDateRangeDefault).toBe(FieldDateRangeDefault);
        expect(getDisplayWidgetById("FieldWidgetType.6b05efe89944e82d4a1ed08f")).toBe(FieldDateRangeDefault);
    });
});
