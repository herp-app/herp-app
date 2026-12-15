import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { IFormatting } from "./bind.js";
import { bind, bindFormatted, bindInline, boundOrOverride, rowPrefix, rowsOf, slotKey } from "./bind.js";

/**
 * @file Specs of the binding helpers every renderer shares: literal and bound
 * values, inline parts, formats, slot overrides, fallbacks, labels and repeats.
 */

const formatting: IFormatting = { locale: "de-DE", currency: "EUR" };

/** Intl may use a narrow no-break space before the currency sign. */
const normalize = (value: string) => value.replace(/ | /g, " ");

describe("bind", () => {

    it("takes literal text as it is and resolves expressions", () => {
        assert.equal(bind("Angebot", {}), "Angebot");
        assert.equal(bind("Nr. {{context(record:/number;)}}", { record: { number: "A-1" } }), "Nr. A-1");
    });

    it("prints nothing for a value that is not there", () => {
        assert.equal(bind("{{context(record:/missing;)}}", { record: {} }), "");
        assert.equal(bind(undefined, {}), "");
    });

    it("never lets a named scope shadow the record", () => {
        const scope = { record: { name: "real" }, scopes: { record: { name: "shadow" } } };
        assert.equal(bind("{{context(record:/name;)}}", scope), "real");
    });
});

describe("bindInline", () => {

    it("joins a label with its formatted value", () => {
        const value = [{ text: "Angebot vom: " }, { text: "{{context(record:/date;)}}", format: "date" as const }];
        assert.equal(bindInline(value, { record: { date: "2026-08-24" } }, undefined, formatting), "Angebot vom: 24.8.2026");
    });

    it("drops the whole line when every bound part is empty", () => {
        const value = [{ text: "Kundennummer: " }, { text: "{{context(record:/customerNumber;)}}" }];
        assert.equal(bindInline(value, { record: {} }, undefined, formatting), "");
    });

    it("keeps a line of literal parts only", () => {
        assert.equal(bindInline([{ text: "Design3 " }, { text: "GmbH" }], {}, undefined, formatting), "Design3 GmbH");
    });
});

describe("bindFormatted", () => {

    it("formats a single expression from its raw value", () => {
        const printed = bindFormatted("{{context(record:/total;)}}", { record: { total: { amount: 107.28, unit: "EUR" } } }, "currency", formatting);
        assert.equal(normalize(printed), "107,28 €");
    });

    it("prints a value that does not fit its format as it is", () => {
        assert.equal(bindFormatted("{{context(record:/total;)}}", { record: { total: "on request" } }, "currency", formatting), "on request");
    });

    it("prints a date in the pattern of the formatting", () => {
        const withPattern: IFormatting = { ...formatting, datePattern: "dd.MM.yyyy" };
        assert.equal(bindFormatted("{{context(record:/date;)}}", { record: { date: "2026-08-04" } }, "date", withPattern), "04.08.2026");
    });
});

describe("boundOrOverride", () => {

    it("takes an editor's text over the binding, keyed by the row", () => {
        const scope = { item: { _hid: "P.1", notes: "bound" }, slotPrefix: "P.1" };
        const result = boundOrOverride("{{context(item:/notes;)}}", "notes", scope, { "P.1.notes": "typed" }, undefined, formatting);
        assert.deepEqual(result, { text: "typed", slotKey: "P.1.notes" });
    });

    it("tries the fallbacks in order until one is not empty", () => {
        const scope = { item: { variant: { title: "" }, product: { title: "Schild" } } };
        const result = boundOrOverride(
            "{{context(item:/title;)}}", undefined, scope, {}, undefined, formatting,
            ["{{context(item:/variant/title;)}}", "{{context(item:/product/title;)}}"],
        );
        assert.equal(result.text, "Schild");
    });

    it("prints a label for a known value, and an empty label hides it", () => {
        const labels = { alternate: "Alternativposition", primary: "" };
        assert.equal(boundOrOverride("{{context(item:/type;)}}", undefined, { item: { type: "alternate" } }, {}, undefined, formatting, undefined, labels).text, "Alternativposition");
        assert.equal(boundOrOverride("{{context(item:/type;)}}", undefined, { item: { type: "primary" } }, {}, undefined, formatting, undefined, labels).text, "");
    });
});

describe("repeats", () => {

    it("identifies a row by its hid, else by its index", () => {
        assert.equal(rowPrefix({ _hid: "P.7" }, 3), "P.7");
        assert.equal(rowPrefix({ title: "no hid" }, 3), "3");
        assert.equal(slotKey("notes", { slotPrefix: "P.7" }), "P.7.notes");
        assert.equal(slotKey("intro", {}), "intro");
    });

    it("yields no rows for a repeat that is not a list", () => {
        assert.deepEqual(rowsOf("{{context(record:/positions;)}}", { record: { positions: { not: "a list" } } }), []);
        assert.equal(rowsOf("{{context(record:/positions;)}}", { record: { positions: [1, 2] } }).length, 2);
    });
});
