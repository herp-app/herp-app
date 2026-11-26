import { describe, expect, it } from "vitest";
import { DATE_TIME_VALUE, TIME_VALUE, stepMinute } from "./timeValue";

/**
 * @file Specs of the plain time values of herp-ui: "HH:mm" and "YYYY-MM-DDTHH:mm" are read and
 * written without any zone (a text with a zone or offset is not read), seconds are dropped, the
 * minute step rounds up, down or to the nearest step, and min / max hold a value in its range.
 */

describe("stepMinute", () => {
    it("keeps a minute on the step and every minute with step 1", () => {
        expect(stepMinute(30, 15, "nearest")).toEqual({ minute: 30, nextHour: false });
        expect(stepMinute(7, 1, "up")).toEqual({ minute: 7, nextHour: false });
    });

    it("goes to the next or previous step and stays in the hour like the arrow keys", () => {
        expect(stepMinute(16, 15, "up")).toEqual({ minute: 30, nextHour: false });
        expect(stepMinute(46, 15, "up")).toEqual({ minute: 0, nextHour: false });
        expect(stepMinute(59, 15, "down")).toEqual({ minute: 45, nextHour: false });
        expect(stepMinute(14, 15, "down")).toEqual({ minute: 0, nextHour: false });
    });

    it("rounds to the nearest step, a half step up, the end of the hour into the next hour", () => {
        expect(stepMinute(7, 15, "nearest")).toEqual({ minute: 0, nextHour: false });
        expect(stepMinute(8, 15, "nearest")).toEqual({ minute: 15, nextHour: false });
        expect(stepMinute(5, 10, "nearest")).toEqual({ minute: 10, nextHour: false });
        expect(stepMinute(53, 15, "nearest")).toEqual({ minute: 0, nextHour: true });
    });
});

describe("TIME_VALUE", () => {
    it("reads and writes HH:mm and drops seconds", () => {
        const time = TIME_VALUE.parse("09:05:30");
        expect(time && TIME_VALUE.format(time)).toBe("09:05");
        expect(TIME_VALUE.parse("23:59") && TIME_VALUE.format(TIME_VALUE.parse("23:59")!)).toBe("23:59");
    });

    it("reads nothing from empty or unreadable text", () => {
        for (const text of [null, undefined, "", "09", "9:05", "24:00", "12:60", "noon", "2026-11-24T09:05"]) {
            expect(TIME_VALUE.parse(text)).toBeNull();
        }
    });

    it("rounds a typed time to the step and stays in the day at midnight", () => {
        const at = (text: string) => TIME_VALUE.parse(text)!;
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("09:53"), { step: 15, direction: "nearest" }))).toBe("10:00");
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("23:53"), { step: 15, direction: "nearest" }))).toBe("23:45");
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("09:01"), { step: 15, direction: "up" }))).toBe("09:15");
    });

    it("holds a time between min and max", () => {
        const at = (text: string) => TIME_VALUE.parse(text)!;
        const range = { step: 1, direction: "nearest" as const, min: at("08:00"), max: at("18:00") };
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("07:59"), range))).toBe("08:00");
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("20:15"), range))).toBe("18:00");
        expect(TIME_VALUE.format(TIME_VALUE.normalize(at("12:34"), range))).toBe("12:34");
    });

    it("is never half typed", () => {
        expect(TIME_VALUE.isHalfTyped(TIME_VALUE.parse("00:00")!)).toBe(false);
    });
});

describe("DATE_TIME_VALUE", () => {
    it("reads and writes a local date time without zone, a day alone at midnight", () => {
        const at = DATE_TIME_VALUE.parse("2026-11-24T09:05:30");
        expect(at && DATE_TIME_VALUE.format(at)).toBe("2026-11-24T09:05");
        const day = DATE_TIME_VALUE.parse("2026-11-24");
        expect(day && DATE_TIME_VALUE.format(day)).toBe("2026-11-24T00:00");
    });

    it("does not read a text with a zone or an offset, the caller converts with herp-times", () => {
        for (const text of ["2026-11-24T09:05Z", "2026-11-24T09:05+01:00", "2026-11-24T09:05[Europe/Berlin]", "2026-02-30T09:00", "", null]) {
            expect(DATE_TIME_VALUE.parse(text)).toBeNull();
        }
    });

    it("rounds over the hour and the day, and holds the value between min and max", () => {
        const at = (text: string) => DATE_TIME_VALUE.parse(text)!;
        expect(DATE_TIME_VALUE.format(DATE_TIME_VALUE.normalize(at("2026-12-31T23:53"), { step: 15, direction: "nearest" }))).toBe("2027-01-01T00:00");
        const range = { step: 1, direction: "nearest" as const, min: at("2026-11-10T08:00"), max: at("2026-11-20T18:00") };
        expect(DATE_TIME_VALUE.format(DATE_TIME_VALUE.normalize(at("2026-11-10T07:00"), range))).toBe("2026-11-10T08:00");
        expect(DATE_TIME_VALUE.format(DATE_TIME_VALUE.normalize(at("2026-11-21T07:00"), range))).toBe("2026-11-20T18:00");
    });

    it("takes a year below 1000 for one still being typed", () => {
        expect(DATE_TIME_VALUE.isHalfTyped(DATE_TIME_VALUE.parse("0202-03-07T09:00")!)).toBe(true);
        expect(DATE_TIME_VALUE.isHalfTyped(DATE_TIME_VALUE.parse("2025-03-07T09:00")!)).toBe(false);
    });
});
