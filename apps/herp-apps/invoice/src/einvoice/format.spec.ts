import { describe, expect, it } from "@jest/globals";
import { formatAmount, formatDate, formatPercent, formatQuantity, formatUnitPrice, hasAtMostDecimals, roundHalfUp, toCents } from "./format.js";

/**
 * @file Specs for the number and date formatting of the CII output.
 */

describe("roundHalfUp", () => {
    it("rounds half away from zero without binary float surprises", () => {
        expect(roundHalfUp(1.005, 2)).toBe(1.01);
        expect(roundHalfUp(2.675, 2)).toBe(2.68);
        expect(roundHalfUp(-1.005, 2)).toBe(-1.01);
        expect(roundHalfUp(1.004999, 2)).toBe(1);
        expect(roundHalfUp(12.34565, 4)).toBe(12.3457);
        expect(roundHalfUp(0, 2)).toBe(0);
    });
});

describe("toCents", () => {
    it("turns an amount into whole cents", () => {
        expect(toCents(0.1 + 0.2)).toBe(30);
        expect(toCents(-12.345)).toBe(-1235);
        expect(toCents(19.99)).toBe(1999);
    });
});

describe("hasAtMostDecimals", () => {
    it("accepts values that carry no more than the given decimals", () => {
        expect(hasAtMostDecimals(12.34, 2)).toBe(true);
        expect(hasAtMostDecimals(0.1 + 0.2, 2)).toBe(true);
        expect(hasAtMostDecimals(12.345, 2)).toBe(false);
        expect(hasAtMostDecimals(1.2345, 4)).toBe(true);
        expect(hasAtMostDecimals(1.23456, 4)).toBe(false);
    });
});

describe("formatAmount", () => {
    it("writes two decimals with a dot", () => {
        expect(formatAmount(12)).toBe("12.00");
        expect(formatAmount(12.5)).toBe("12.50");
        expect(formatAmount(1234567.891)).toBe("1234567.89");
        expect(formatAmount(-0.004)).toBe("0.00");
        expect(formatAmount(-3.2)).toBe("-3.20");
    });

    it("throws on numbers that are not finite", () => {
        expect(() => formatAmount(Number.NaN)).toThrow();
        expect(() => formatAmount(Number.POSITIVE_INFINITY)).toThrow();
    });
});

describe("formatUnitPrice", () => {
    it("writes at least two and at most four decimals", () => {
        expect(formatUnitPrice(12)).toBe("12.00");
        expect(formatUnitPrice(12.5)).toBe("12.50");
        expect(formatUnitPrice(0.1234)).toBe("0.1234");
        expect(formatUnitPrice(1.23456)).toBe("1.2346");
        expect(formatUnitPrice(1.2)).toBe("1.20");
        expect(formatUnitPrice(1.235)).toBe("1.235");
    });
});

describe("formatQuantity", () => {
    it("writes up to four decimals without trailing zeros", () => {
        expect(formatQuantity(10)).toBe("10");
        expect(formatQuantity(2.5)).toBe("2.5");
        expect(formatQuantity(0.33333)).toBe("0.3333");
        expect(formatQuantity(1.10001)).toBe("1.1");
    });
});

describe("formatPercent", () => {
    it("writes two decimals", () => {
        expect(formatPercent(19)).toBe("19.00");
        expect(formatPercent(7)).toBe("7.00");
        expect(formatPercent(0)).toBe("0.00");
        expect(formatPercent(2.5)).toBe("2.50");
    });
});

describe("formatDate", () => {
    it("turns an ISO date into the CII format 102", () => {
        expect(formatDate("2026-12-07")).toBe("20261207");
    });

    it("throws on anything that is not an ISO calendar date", () => {
        expect(() => formatDate("07.12.2026")).toThrow();
        expect(() => formatDate("2026-13-01")).toThrow();
        expect(() => formatDate("2026-02-30")).toThrow();
        expect(() => formatDate("2026-12-07T10:00:00Z")).toThrow();
    });
});
