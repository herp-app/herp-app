import { toJsonValues } from "./jsonValues.js";

/**
 * @file Specs for toJsonValues: values become what JSON gives on the wire (dates as ISO strings,
 * undefined keys dropped), and the input stays as it is.
 */

describe("toJsonValues", () => {

    it("turns dates into ISO strings, also nested and in arrays", () => {
        const result = toJsonValues({
            at: new Date("2026-01-01T00:00:00.000Z"),
            period: { start: new Date("2026-01-02T10:00:00.000Z") },
            dates: [new Date("2026-01-03T00:00:00.000Z")],
        });
        expect(result).toEqual({
            at: "2026-01-01T00:00:00.000Z",
            period: { start: "2026-01-02T10:00:00.000Z" },
            dates: ["2026-01-03T00:00:00.000Z"],
        });
    });

    it("drops undefined keys like JSON does", () => {
        expect(toJsonValues({ a: 1, b: undefined })).toEqual({ a: 1 });
        expect(Object.keys(toJsonValues({ a: 1, b: undefined }))).toEqual(["a"]);
    });

    it("gives an empty object for undefined or null", () => {
        expect(toJsonValues(undefined)).toEqual({});
        expect(toJsonValues(null)).toEqual({});
    });

    it("returns a copy and leaves the input alone", () => {
        const date = new Date("2026-01-01T00:00:00.000Z");
        const input = { nested: { at: date } };
        const result = toJsonValues(input);
        expect(result.nested).not.toBe(input.nested);
        expect(input.nested.at).toBe(date);
    });
});
