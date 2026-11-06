import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatValue } from "./format.js";

/**
 * @file Specs of value formatting — moved here from the PDF app together with
 * the code; the PDF app keeps the specs of how its renderer prints them.
 */

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string | undefined) => value?.replace(/ | /g, " ");

describe("formatValue", () => {

    it("prints a measure in its own currency", () => {
        assert.equal(normalize(formatValue({ amount: 17.88, unit: "EUR" }, "currency", "de-DE", "EUR")), "17,88 €");
        assert.equal(normalize(formatValue({ amount: 5, unit: "USD" }, "currency", "de-DE", "EUR")), "5,00 $");
    });

    it("prints a plain number in the document's currency", () => {
        assert.equal(normalize(formatValue(107.28, "currency", "de-DE", "EUR")), "107,28 €");
    });

    it("prints a quantity without unit and without needless decimals", () => {
        assert.equal(formatValue({ amount: 6, unit: "pcs" }, "number", "de-DE", "EUR"), "6");
        assert.equal(formatValue(1.5, "number", "de-DE", "EUR"), "1,5");
    });

    it("prints a stored fraction as a percentage", () => {
        assert.equal(normalize(formatValue(0.19, "percent", "de-DE", "EUR")), "19 %");
    });

    it("prints dates short and long", () => {
        assert.equal(formatValue("2026-08-24T10:00:00.000Z", "date", "de-DE", "EUR"), "24.8.2026");
        assert.equal(formatValue("2026-09-23", "dateLong", "de-DE", "EUR"), "Mittwoch, 23. September 2026");
    });

    it("gives up on a value that does not fit, so the caller prints it raw", () => {
        assert.equal(formatValue("abc", "currency", "de-DE", "EUR"), undefined);
        assert.equal(formatValue("not a date", "date", "de-DE", "EUR"), undefined);
    });
});
