// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import type { IFieldDocument, IFieldWidget } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Specs of the "Subfields as String" display of a document: plain subfields, and composite
 * subfields (a date range in the display zone and the user's locale, a measure with amount and
 * unit, a key value map) in the line and in a template. Run it also under TZ=America/Los_Angeles
 * and TZ=Pacific/Auckland.
 */

/** Translated strings of the test. A key that is not here comes back as itself. */
const translations = vi.hoisted((): Record<string, string> => ({}));

vi.mock("../../../translation/Translation", () => {
    const translate = (text: string) => translations[text] ?? text;
    return {
        default: ({ children }: { children: ReactNode }) => <>{children}</>,
        t: translate,
        useT: () => translate,
        getTranslations: () => ({}),
        reportMissingTranslationKey: () => undefined,
    };
});

const { default: FieldDocumentContent } = await import("./FieldDocumentContent");
const { displayTimeZoneAtom } = await import("../../../../utils/displayTimeZone");
const { userAtom } = await import("../../../user/UserContext");

type Props = ComponentProps<typeof FieldDocumentContent>;

const field = {
    _hid: "Field__document.6b05f0000000000000000031",
    name: "booking",
    label: "Booking",
    fieldType: "document",
    fields: {
        title: { _hid: "Field__string.6b05f0000000000000000032", name: "title", label: "Title", fieldType: "string" },
        period: { _hid: "Field__dateRange.6b05f0000000000000000033", name: "period", label: "Period", fieldType: "dateRange" },
        weight: {
            _hid: "Field__measure.6b05f0000000000000000034",
            name: "weight",
            label: "Weight",
            fieldType: "measure",
            fields: { unit: { itemsMeta: { kilogram: { symbol: "kg" } } } },
        },
        address: { _hid: "Field__document.6b05f0000000000000000035", name: "address", label: "Address", fieldType: "document" },
        meta: { _hid: "Field__keyValue.6b05f0000000000000000037", name: "meta", label: "Meta", fieldType: "keyValue" },
    },
} as unknown as IFieldDocument;

const TIMED = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" };
const ONE_DAY = { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true };

/** Renders the document line (or the template) of the subfield values in the display zone for a
 *  user of the language and gives its text. */
function renderLine(subValues: Record<string, unknown>, zone: string, template?: string, language = "de"): string {
    const value: Props["value"] = { _hid: "Booking.6b05f0000000000000000036", ...subValues };
    const store = createStore();
    store.set(displayTimeZoneAtom, zone);
    store.set(userAtom, { ...store.get(userAtom), language });
    const widget = template ? { _hid: "FieldWidget.6b05f0000000000000000038", configuration: { template } } as unknown as Props["widget"] : undefined;
    const { container } = render(<Provider store={store}>
        <FieldDocumentContent value={value} field={field} display={{ _hid: "" }} widget={widget as IFieldWidget | undefined} />
    </Provider>);
    return container.textContent ?? "";
}

beforeEach(() => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("de-DE");
    for (const key of Object.keys(translations)) delete translations[key];
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("<FieldDocumentContent>", () => {
    it("shows plain subfields as label: value", () => {
        expect(renderLine({ title: "Climbing course" }, "Europe/Berlin")).toContain("Title: Climbing course");
    });

    it("shows a date range subfield in the display zone", () => {
        expect(renderLine({ period: TIMED }, "America/New_York")).toContain("Period: 24.11.2026, 03:00–04:30 Uhr");
        cleanup();
        expect(renderLine({ period: TIMED }, "Europe/Berlin")).toContain("Period: 24.11.2026, 09:00–10:30 Uhr");
    });

    it("never converts an all-day date range subfield", () => {
        expect(renderLine({ period: ONE_DAY }, "America/Los_Angeles")).toContain("Period: 24.11.2026");
        cleanup();
        expect(renderLine({ period: ONE_DAY }, "Pacific/Auckland")).toContain("Period: 24.11.2026");
    });

    it("shows a measure subfield with its amount and translated unit", () => {
        translations.kg = "Kilogramm";
        expect(renderLine({ weight: { amount: 12.5, unit: "kilogram" } }, "Europe/Berlin")).toContain("Weight: 12.5 Kilogramm");
    });

    it("shows a measure with amount 0", () => {
        expect(renderLine({ weight: { amount: 0, unit: "kilogram" } }, "Europe/Berlin")).toContain("Weight: 0 kg");
    });

    it("shows a key value subfield as its pairs", () => {
        expect(renderLine({ meta: { a: 1, b: "x" } }, "Europe/Berlin")).toContain("Meta: a: 1, b: x");
    });

    it("shows a date range in the user's language, not in the browser's", () => {
        vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
        expect(renderLine({ period: TIMED }, "Europe/Berlin")).toContain("Period: 24.11.2026, 09:00–10:30 Uhr");
    });

    it("shows all subfields in one line and never [object Object]", () => {
        const text = renderLine({ title: "Course", period: TIMED, weight: { amount: 3, unit: "kilogram" } }, "Europe/Berlin");
        expect(text).toContain("Title: Course");
        expect(text).toContain("Period: 24.11.2026, 09:00–10:30 Uhr");
        expect(text).toContain("Weight: 3 kg");
        expect(text).not.toContain("[object Object]");
    });

    it("skips an empty composite subfield and an object without a text conversion", () => {
        const text = renderLine({ title: "Course", period: {}, weight: { unit: "kilogram" }, address: { city: "Krumbach" }, title2: { nested: true } }, "Europe/Berlin");
        expect(text).toContain("Title: Course");
        expect(text).not.toContain("Period");
        expect(text).not.toContain("Weight");
        expect(text).not.toContain("Address");
        expect(text).not.toContain("title2");
        expect(text).not.toContain("[object Object]");
    });
});

describe("<FieldDocumentContent> with a template", () => {
    it("shows a date range pill in the display zone and a measure pill with its unit", () => {
        const template = "P {{context(documentValues:/period;)}} W {{context(documentValues:/weight;)}}";
        const text = renderLine({ period: TIMED, weight: { amount: 3, unit: "kilogram" } }, "America/New_York", template);
        expect(text).toContain("P 24.11.2026, 03:00–04:30 Uhr W 3 kg");
        expect(text).not.toContain("[object Object]");
    });

    it("shows a template of only one date range pill as text", () => {
        const text = renderLine({ period: TIMED }, "Europe/Berlin", "{{context(documentValues:/period;)}}");
        expect(text).toContain("24.11.2026, 09:00–10:30 Uhr");
        expect(text).not.toContain("[object Object]");
    });

    it("keeps the parts of a composite subfield reachable", () => {
        const template = "From {{context(documentValues:/period/startLocal;)}} in {{context(documentValues:/weight/unit;)}}";
        expect(renderLine({ period: TIMED, weight: { amount: 3, unit: "kilogram" } }, "Europe/Berlin", template)).toContain("From 2026-11-24T09:00 in kilogram");
    });
});
