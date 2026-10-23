import { describe, expect, it } from "@jest/globals";
import { renderTemplate } from "./render.js";

/**
 * @file How the PDF renderer prints formatted values — the formats themselves
 * are specified in herp-blocks, where `formatValue` lives.
 */

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string | undefined) => value?.replace(/ | /g, " ");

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
