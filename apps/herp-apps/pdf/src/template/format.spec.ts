import { describe, expect, it } from "@jest/globals";
import { formatValue } from "./format.js";
import { renderTemplate } from "./render.js";

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string | undefined) => value?.replace(/ | /g, " ");

describe("formatValue", () => {

    it("prints a measure in its own currency", () => {
        expect(normalize(formatValue({ amount: 17.88, unit: "EUR" }, "currency", "de-DE", "EUR"))).toBe("17,88 €");
        expect(normalize(formatValue({ amount: 5, unit: "USD" }, "currency", "de-DE", "EUR"))).toBe("5,00 $");
    });

    it("prints a plain number in the template's currency", () => {
        expect(normalize(formatValue(107.28, "currency", "de-DE", "EUR"))).toBe("107,28 €");
    });

    it("prints a quantity without unit and without needless decimals", () => {
        expect(formatValue({ amount: 6, unit: "pcs" }, "number", "de-DE", "EUR")).toBe("6");
        expect(formatValue(1.5, "number", "de-DE", "EUR")).toBe("1,5");
    });

    it("prints a stored fraction as a percentage", () => {
        expect(normalize(formatValue(0.19, "percent", "de-DE", "EUR"))).toBe("19 %");
    });

    it("prints dates short and long", () => {
        expect(formatValue("2026-08-24T10:00:00.000Z", "date", "de-DE", "EUR")).toBe("24.8.2026");
        expect(formatValue("2026-09-23", "dateLong", "de-DE", "EUR")).toBe("Mittwoch, 23. September 2026");
    });

    it("gives up on a value that does not fit, so the caller prints it raw", () => {
        expect(formatValue("abc", "currency", "de-DE", "EUR")).toBeUndefined();
        expect(formatValue("not a date", "date", "de-DE", "EUR")).toBeUndefined();
    });
});

describe("renderTemplate with formats", () => {

    it("formats single-expression cells and totals, and leaves an edited slot as typed", async () => {
        const html = await renderTemplate({
            blocks: [
                { type: "text", value: "{{context(record:/validUntil;)}}", format: "dateLong" },
                {
                    type: "table",
                    repeat: "{{context(record:/positions;)}}",
                    columns: [
                        { label: "Einzelpreis", cell: [{ text: "{{context(item:/price/unitPrice;)}}", format: "currency" }] },
                        { label: "Notiz", cell: [{ text: "{{context(item:/notes;)}}", slot: "notes" }] },
                    ],
                },
                { type: "totals", rows: [{ label: "Summe (netto)", value: "{{context(record:/netTotal;)}}", format: "currency" }] },
            ],
        }, {
            data: {
                validUntil: "2026-09-23",
                netTotal: { amount: 107.28, unit: "EUR" },
                positions: [{ _hid: "P.1", price: { unitPrice: { amount: 17.88, unit: "EUR" } }, notes: "x" }],
            },
            overrides: { "P.1.notes": "handgeschrieben" },
        });

        const printed = normalize(html) ?? "";
        expect(printed).toContain("Mittwoch, 23. September 2026");
        expect(printed).toContain("17,88 €");
        expect(printed).toContain("107,28 €");
        expect(printed).toContain("handgeschrieben");
    });

    it("prints an unfit value raw instead of an empty cell", async () => {
        const html = await renderTemplate({
            blocks: [{ type: "text", value: "{{context(record:/total;)}}", format: "currency" }],
        }, { data: { total: "on request" } });

        expect(html).toContain("on request");
    });
});
