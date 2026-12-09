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

    it("prints a unit price with two to four decimals, as the e-invoice states it", () => {
        assert.equal(normalize(formatValue(0.1234, "price", "de-DE", "EUR")), "0,1234 €");
        assert.equal(normalize(formatValue({ amount: 600, unit: "EUR" }, "price", "de-DE", "EUR")), "600,00 €");
        assert.equal(normalize(formatValue(12.5, "price", "de-DE", "EUR")), "12,50 €");
        assert.equal(normalize(formatValue(0.12345, "price", "de-DE", "EUR")), "0,1235 €");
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

    it("prints a day as that day, in whatever zone the process runs", () => {
        // A day has no zone: it must never turn into the day before west of Greenwich.
        assert.equal(formatValue("2026-12-03", "date", "de-DE", "EUR"), "3.12.2026");
        assert.equal(formatValue("2026-12-03", "dateLong", "de-DE", "EUR"), "Donnerstag, 3. Dezember 2026");
    });
});

describe("formatValue with a date pattern", () => {

    it("prints a day in the pattern, with leading zeros where it asks for them", () => {
        assert.equal(formatValue("2026-12-03", "date", "de-DE", "EUR", { datePattern: "dd.MM.yyyy" }), "03.12.2026");
        assert.equal(formatValue("2026-12-03", "date", "en-US", "USD", { datePattern: "MM/dd/yyyy" }), "12/03/2026");
        assert.equal(formatValue("2026-12-03", "date", "de-DE", "EUR", { datePattern: "d.M.yy" }), "3.12.26");
    });

    it("prints an instant on its day in the given zone", () => {
        const lateEvening = "2026-12-03T23:30:00.000Z";
        assert.equal(formatValue(lateEvening, "date", "de-DE", "EUR", { datePattern: "dd.MM.yyyy", timeZone: "Europe/Berlin" }), "04.12.2026");
        assert.equal(formatValue(lateEvening, "date", "de-DE", "EUR", { datePattern: "dd.MM.yyyy", timeZone: "America/New_York" }), "03.12.2026");
    });

    it("falls back to the short date of the locale when the pattern is not usable", () => {
        // German date-fns letters a translator might type: T and J are no tokens.
        assert.equal(formatValue("2026-12-03", "date", "de-DE", "EUR", { datePattern: "TT.MM.JJJJ" }), "3.12.2026");
        assert.equal(formatValue("2026-12-03", "date", "de-DE", "EUR", { datePattern: "" }), "3.12.2026");
    });

    it("leaves the long date and a value that is no date alone", () => {
        assert.equal(formatValue("2026-12-03", "dateLong", "de-DE", "EUR", { datePattern: "dd.MM.yyyy" }), "Donnerstag, 3. Dezember 2026");
        assert.equal(formatValue("not a date", "date", "de-DE", "EUR", { datePattern: "dd.MM.yyyy" }), undefined);
        assert.equal(formatValue("2026-02-31", "date", "de-DE", "EUR", { datePattern: "dd.MM.yyyy" }), undefined);
    });
});
