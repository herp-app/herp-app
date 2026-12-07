import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addDays, addMonths, dayBounds, dayOfWeek, daysBetween, startOfMonth, startOfWeek, todayIn } from "./day.js";

/**
 * @file Specs of calendar days in a zone: which day it is now, and where a day starts and ends.
 * The moments sit on both sides of midnight in the zone, so the runs under other process zones
 * really prove that nothing reads the zone of the process. The day helpers (addDays, dayOfWeek,
 * daysBetween, startOfWeek, startOfMonth, addMonths) are pure day math, their specs prove that a
 * zone change day is a normal day. addMonths sets a day that is too big to the last day of the month.
 */

const HOUR = 60 * 60 * 1000;

const iso = (value: Date): string => value.toISOString();

const hours = (bounds: { start: Date; end: Date }): number => (bounds.end.getTime() - bounds.start.getTime()) / HOUR;

describe("todayIn", () => {

    it("gives the day in Berlin on both sides of its midnight", () => {
        assert.equal(todayIn("Europe/Berlin", Date.parse("2026-03-28T22:30:00Z")), "2026-03-28");
        assert.equal(todayIn("Europe/Berlin", Date.parse("2026-03-28T23:30:00Z")), "2026-03-29");
    });

    it("gives the day in Auckland on both sides of its midnight", () => {
        assert.equal(todayIn("Pacific/Auckland", Date.parse("2026-03-29T10:30:00Z")), "2026-03-29");
        assert.equal(todayIn("Pacific/Auckland", Date.parse("2026-03-29T21:30:00Z")), "2026-03-30");
    });

    it("gives the day in zones with a 30 or 45 minute offset", () => {
        assert.equal(todayIn("Asia/Kolkata", Date.parse("2026-06-30T18:29:00Z")), "2026-06-30");
        assert.equal(todayIn("Asia/Kolkata", Date.parse("2026-06-30T18:30:00Z")), "2026-07-01");
        assert.equal(todayIn("Asia/Kathmandu", Date.parse("2026-06-30T18:14:00Z")), "2026-06-30");
        assert.equal(todayIn("Asia/Kathmandu", Date.parse("2026-06-30T18:15:00Z")), "2026-07-01");
    });

    it("gives the UTC day in UTC", () => {
        assert.equal(todayIn("UTC", Date.parse("2026-12-31T23:59:59Z")), "2026-12-31");
        assert.equal(todayIn("UTC", Date.parse("2027-01-01T00:00:00Z")), "2027-01-01");
    });

    it("uses the clock when no moment is given", () => {
        const before = todayIn("UTC", Date.now());
        const today = todayIn("UTC");
        const after = todayIn("UTC", Date.now());
        assert.ok(today === before || today === after);
        assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
    });

    it("throws on an invalid zone or moment", () => {
        assert.throws(() => todayIn("Mars/X", 0), /invalid time zone "Mars\/X"/);
        assert.throws(() => todayIn("UTC", Number.NaN), /invalid moment/);
    });

    it("throws on a number outside the range of Date instead of giving NaN text", () => {
        for (const now of [8.64e15 + 1, -8.64e15 - 1, 1e16, -1e16]) {
            assert.throws(() => todayIn("UTC", now), /herp-times: invalid moment/, String(now));
        }
    });
});

describe("dayBounds", () => {

    it("gives a 23 hour day when Berlin moves to summer time", () => {
        const bounds = dayBounds("2026-03-29", "Europe/Berlin");
        assert.equal(iso(bounds.start), "2026-03-28T23:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-03-29T22:00:00.000Z");
        assert.equal(hours(bounds), 23);
    });

    it("gives a 25 hour day when Berlin moves back to winter time", () => {
        const bounds = dayBounds("2026-10-25", "Europe/Berlin");
        assert.equal(iso(bounds.start), "2026-10-24T22:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-10-25T23:00:00.000Z");
        assert.equal(hours(bounds), 25);
    });

    it("gives a 24 hour day on a normal Berlin day", () => {
        const bounds = dayBounds("2026-03-28", "Europe/Berlin");
        assert.equal(iso(bounds.start), "2026-03-27T23:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-03-28T23:00:00.000Z");
    });

    it("starts the day at the first moment that exists when midnight is skipped", () => {
        // Santiago jumps from 00:00 to 01:00 on this day
        const bounds = dayBounds("2026-09-06", "America/Santiago");
        assert.equal(iso(bounds.start), "2026-09-06T04:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-09-07T03:00:00.000Z");
        assert.equal(hours(bounds), 23);
    });

    it("starts the day at the first of two midnights", () => {
        // Havana goes back from 01:00 to 00:00 on this day, so midnight exists twice
        const bounds = dayBounds("2026-11-01", "America/Havana");
        assert.equal(iso(bounds.start), "2026-11-01T04:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-11-02T05:00:00.000Z");
        assert.equal(hours(bounds), 25);
        // the day before ends at the first of the two midnights
        assert.equal(iso(dayBounds("2026-10-31", "America/Havana").end), "2026-11-01T04:00:00.000Z");
    });

    it("works with 30 and 45 minute offsets and in UTC", () => {
        const kolkata = dayBounds("2026-07-01", "Asia/Kolkata");
        assert.equal(iso(kolkata.start), "2026-06-30T18:30:00.000Z");
        assert.equal(iso(kolkata.end), "2026-07-01T18:30:00.000Z");
        const kathmandu = dayBounds("2026-07-01", "Asia/Kathmandu");
        assert.equal(iso(kathmandu.start), "2026-06-30T18:15:00.000Z");
        assert.equal(iso(kathmandu.end), "2026-07-01T18:15:00.000Z");
        const utc = dayBounds("2028-02-29", "UTC");
        assert.equal(iso(utc.start), "2028-02-29T00:00:00.000Z");
        assert.equal(iso(utc.end), "2028-03-01T00:00:00.000Z");
    });

    it("crosses the end of a year", () => {
        const bounds = dayBounds("2026-12-31", "Pacific/Auckland");
        assert.equal(iso(bounds.start), "2026-12-30T11:00:00.000Z");
        assert.equal(iso(bounds.end), "2026-12-31T11:00:00.000Z");
    });

    it("agrees with todayIn for its own start and for the last moment before its end", () => {
        const bounds = dayBounds("2026-10-25", "Europe/Berlin");
        assert.equal(todayIn("Europe/Berlin", bounds.start.getTime()), "2026-10-25");
        assert.equal(todayIn("Europe/Berlin", bounds.end.getTime() - 1), "2026-10-25");
        assert.equal(todayIn("Europe/Berlin", bounds.end.getTime()), "2026-10-26");
    });

    it("throws on a bad day instead of guessing", () => {
        assert.throws(() => dayBounds("2026-02-30", "Europe/Berlin"), /invalid day "2026-02-30"/);
        assert.throws(() => dayBounds("2026-13-01", "Europe/Berlin"), /invalid day/);
        assert.throws(() => dayBounds("2026-3-29", "Europe/Berlin"), /invalid day/);
        assert.throws(() => dayBounds("2026-03-29T00:00", "Europe/Berlin"), /invalid day/);
        assert.throws(() => dayBounds("", "Europe/Berlin"), /invalid day/);
    });

    it("throws on an invalid zone", () => {
        assert.throws(() => dayBounds("2026-03-29", "Mars/X"), /invalid time zone "Mars\/X"/);
    });

    it("works up to the day before the last day and throws on the last day, because it has no end", () => {
        assert.equal(iso(dayBounds("9999-12-30", "UTC").end), "9999-12-31T00:00:00.000Z");
        assert.throws(() => dayBounds("9999-12-31", "UTC"), /out of the years 1 to 9999/);
    });
});

describe("years at the edges", () => {

    it("pads a year below 1000 to four digits", () => {
        assert.equal(todayIn("UTC", Date.parse("0999-12-31T23:00:00Z")), "0999-12-31");
    });

    it("throws for a moment before the year 1 or after the year 9999", () => {
        assert.throws(() => todayIn("UTC", Date.parse("-000001-06-01T00:00:00Z")), /out of the years 1 to 9999/);
        assert.throws(() => todayIn("UTC", Date.parse("+010000-06-15T12:00:00Z")), /out of the years 1 to 9999/);
    });
});

/** The next day of a UTC midnight, built with Date only as a second opinion for the day math. */
const oracleNext = (value: Date): Date => new Date(value.getTime() + 24 * HOUR);

/** The day "YYYY-MM-DD" of a UTC midnight. */
const oracleDay = (value: Date): string => value.toISOString().slice(0, 10);

/** The ISO weekday (Monday 1 to Sunday 7) of a UTC midnight. */
const oracleWeekday = (value: Date): number => value.getUTCDay() || 7;

describe("addDays", () => {

    it("moves over the Berlin zone change days by exactly one day", () => {
        assert.equal(addDays("2026-03-28", 1), "2026-03-29");
        assert.equal(addDays("2026-03-29", 1), "2026-03-30");
        assert.equal(addDays("2026-10-24", 1), "2026-10-25");
        assert.equal(addDays("2026-10-25", 1), "2026-10-26");
        assert.equal(addDays("2026-10-26", -1), "2026-10-25");
    });

    it("crosses the end of a month and of a year in both directions", () => {
        assert.equal(addDays("2026-12-31", 1), "2027-01-01");
        assert.equal(addDays("2027-01-01", -1), "2026-12-31");
        assert.equal(addDays("2026-03-01", -1), "2026-02-28");
        assert.equal(addDays("2026-04-30", 1), "2026-05-01");
        assert.equal(addDays("2026-11-23", 28), "2026-12-21");
    });

    it("knows the leap years", () => {
        assert.equal(addDays("2028-02-28", 1), "2028-02-29");
        assert.equal(addDays("2028-03-01", -1), "2028-02-29");
        assert.equal(addDays("2100-02-28", 1), "2100-03-01");
        assert.equal(addDays("2000-02-28", 1), "2000-02-29");
        assert.equal(addDays("2026-11-24", 365), "2027-11-24");
        assert.equal(addDays("2027-11-24", 366), "2028-11-24");
    });

    it("gives the same day for zero and for minus zero", () => {
        assert.equal(addDays("2026-11-24", 0), "2026-11-24");
        assert.equal(addDays("2026-11-24", -0), "2026-11-24");
    });

    it("agrees with a day by day walk over ten years", () => {
        let oracle = new Date(Date.UTC(1999, 11, 1));
        let day = "1999-12-01";
        for (let index = 0; index < 3700; index++) {
            assert.equal(day, oracleDay(oracle));
            assert.equal(addDays(day, 1), oracleDay(oracleNext(oracle)));
            assert.equal(addDays("1999-12-01", index), day, String(index));
            assert.equal(addDays(day, -index), "1999-12-01", String(index));
            oracle = oracleNext(oracle);
            day = oracleDay(oracle);
        }
    });

    it("pads a year below 1000 to four digits", () => {
        assert.equal(addDays("0099-12-31", 1), "0100-01-01");
        assert.equal(addDays("0999-12-31", 1), "1000-01-01");
    });

    it("works up to the edges of the years 1 to 9999 and throws behind them", () => {
        assert.equal(addDays("0001-01-01", 3652058), "9999-12-31");
        assert.equal(addDays("9999-12-31", -3652058), "0001-01-01");
        assert.equal(addDays("9999-12-31", 0), "9999-12-31");
        assert.throws(() => addDays("9999-12-31", 1), /out of the years 1 to 9999/);
        assert.throws(() => addDays("0001-01-01", -1), /out of the years 1 to 9999/);
        assert.throws(() => addDays("2026-11-24", Number.MAX_SAFE_INTEGER), /out of the years 1 to 9999/);
    });

    it("throws on a bad day", () => {
        for (const day of ["2026-02-30", "2026-13-01", "2026-1-1", "2026-11-24T00:00", "", "0000-01-01"]) {
            assert.throws(() => addDays(day, 1), /invalid day/, day);
        }
    });

    it("throws on a count that is not a whole number", () => {
        for (const days of [1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53]) {
            assert.throws(() => addDays("2026-11-24", days), /invalid count of days/, String(days));
        }
    });
});

describe("dayOfWeek", () => {

    it("gives the ISO weekday, Monday 1 to Sunday 7", () => {
        assert.equal(dayOfWeek("2026-11-23"), 1);
        assert.equal(dayOfWeek("2026-11-24"), 2);
        assert.equal(dayOfWeek("2026-11-26"), 4);
        assert.equal(dayOfWeek("2026-11-28"), 6);
        assert.equal(dayOfWeek("2026-11-29"), 7);
    });

    it("knows the weekday far away from today", () => {
        assert.equal(dayOfWeek("1970-01-01"), 4);
        assert.equal(dayOfWeek("2000-01-01"), 6);
        assert.equal(dayOfWeek("0001-01-01"), 1);
        assert.equal(dayOfWeek("9999-12-31"), 5);
    });

    it("knows the weekday before 1970", () => {
        assert.equal(dayOfWeek("1969-12-31"), 3);
        assert.equal(dayOfWeek("1969-12-29"), 1);
        assert.equal(dayOfWeek("1969-12-28"), 7);
        assert.equal(dayOfWeek("1900-01-01"), 1);
        assert.equal(dayOfWeek("1582-10-15"), 5);
    });

    it("agrees with a day by day walk over ten years", () => {
        let oracle = new Date(Date.UTC(1999, 11, 1));
        for (let index = 0; index < 3700; index++) {
            assert.equal(dayOfWeek(oracleDay(oracle)), oracleWeekday(oracle), oracleDay(oracle));
            oracle = oracleNext(oracle);
        }
    });

    it("throws on a bad day", () => {
        assert.throws(() => dayOfWeek("2026-02-30"), /invalid day "2026-02-30"/);
    });
});

describe("daysBetween", () => {

    it("counts the days from the first day to the second day", () => {
        assert.equal(daysBetween("2026-11-23", "2026-12-21"), 28);
        assert.equal(daysBetween("2026-12-21", "2026-11-23"), -28);
        assert.equal(daysBetween("2026-11-24", "2026-11-24"), 0);
        assert.equal(daysBetween("2026-11-24", "2026-11-25"), 1);
    });

    it("counts a zone change day as one day", () => {
        assert.equal(daysBetween("2026-03-28", "2026-03-30"), 2);
        assert.equal(daysBetween("2026-10-24", "2026-10-26"), 2);
    });

    it("knows the leap years", () => {
        assert.equal(daysBetween("2026-01-01", "2027-01-01"), 365);
        assert.equal(daysBetween("2028-01-01", "2029-01-01"), 366);
        assert.equal(daysBetween("2100-01-01", "2101-01-01"), 365);
        assert.equal(daysBetween("2000-01-01", "2001-01-01"), 366);
        assert.equal(daysBetween("0001-01-01", "9999-12-31"), 3652058);
    });

    it("is the count that addDays needs to get from the first day to the second day", () => {
        for (const [from, to] of [["2026-11-24", "2031-07-04"], ["2031-07-04", "1987-02-28"], ["0004-02-29", "0005-03-01"]]) {
            assert.equal(addDays(from, daysBetween(from, to)), to, `${from} ${to}`);
        }
    });

    it("throws on a bad day on either side", () => {
        assert.throws(() => daysBetween("2026-02-30", "2026-03-01"), /invalid day "2026-02-30"/);
        assert.throws(() => daysBetween("2026-03-01", "2026-3-1"), /invalid day "2026-3-1"/);
    });
});

describe("startOfWeek", () => {

    it("gives the Monday of the week when the week starts on Monday", () => {
        assert.equal(startOfWeek("2026-11-26", 1), "2026-11-23");
        assert.equal(startOfWeek("2026-11-23", 1), "2026-11-23");
        assert.equal(startOfWeek("2026-11-29", 1), "2026-11-23");
        assert.equal(startOfWeek("2026-11-30", 1), "2026-11-30");
    });

    it("takes 7 and 0 both for Sunday", () => {
        assert.equal(startOfWeek("2026-11-26", 7), "2026-11-22");
        assert.equal(startOfWeek("2026-11-26", 0), "2026-11-22");
        assert.equal(startOfWeek("2026-11-29", 7), "2026-11-29");
        assert.equal(startOfWeek("2026-11-29", 0), "2026-11-29");
        assert.equal(startOfWeek("2026-11-28", 0), "2026-11-22");
    });

    it("works with any other first day", () => {
        assert.equal(startOfWeek("2026-11-26", 6), "2026-11-21");
        assert.equal(startOfWeek("2026-11-26", 4), "2026-11-26");
        assert.equal(startOfWeek("2026-11-26", 5), "2026-11-20");
        assert.equal(startOfWeek("2026-11-26", 2), "2026-11-24");
    });

    it("crosses the end of a month and of a year", () => {
        assert.equal(startOfWeek("2027-01-01", 1), "2026-12-28");
        assert.equal(startOfWeek("2026-03-01", 1), "2026-02-23");
    });

    it("gives a day on the first day of the week, at most six days back, for every pair of weekday and first day", () => {
        for (let offset = 0; offset < 7; offset++) {
            const day = addDays("2026-11-23", offset);
            for (let first = 0; first <= 7; first++) {
                const start = startOfWeek(day, first);
                const back = daysBetween(start, day);
                assert.equal(dayOfWeek(start), first === 0 ? 7 : first, `${day} ${first}`);
                assert.ok(back >= 0 && back <= 6, `${day} ${first} ${back}`);
            }
        }
    });

    it("throws on a first day that is not 0 to 7", () => {
        for (const first of [-1, 8, 1.5, Number.NaN]) {
            assert.throws(() => startOfWeek("2026-11-26", first), /invalid first day of the week/, String(first));
        }
    });

    it("throws on a bad day and on a week that starts before the year 1", () => {
        assert.throws(() => startOfWeek("2026-02-30", 1), /invalid day "2026-02-30"/);
        assert.throws(() => startOfWeek("0001-01-01", 7), /out of the years 1 to 9999/);
        assert.equal(startOfWeek("0001-01-01", 1), "0001-01-01");
    });
});

describe("startOfMonth", () => {

    it("gives the first day of the month of the day", () => {
        assert.equal(startOfMonth("2026-11-25"), "2026-11-01");
        assert.equal(startOfMonth("2026-11-01"), "2026-11-01");
        assert.equal(startOfMonth("2026-11-30"), "2026-11-01");
        assert.equal(startOfMonth("2028-02-29"), "2028-02-01");
    });

    it("works at the edges of the years 1 to 9999", () => {
        assert.equal(startOfMonth("0001-01-31"), "0001-01-01");
        assert.equal(startOfMonth("9999-12-31"), "9999-12-01");
    });

    it("throws on a bad day", () => {
        assert.throws(() => startOfMonth("2026-02-30"), /invalid day "2026-02-30"/);
        assert.throws(() => startOfMonth("2026-11"), /invalid day "2026-11"/);
    });
});

describe("addMonths", () => {

    it("moves the day by whole months and keeps the day of the month", () => {
        assert.equal(addMonths("2026-11-25", 1), "2026-12-25");
        assert.equal(addMonths("2026-11-25", 0), "2026-11-25");
        assert.equal(addMonths("2026-11-25", 2), "2027-01-25");
        assert.equal(addMonths("2026-11-25", 14), "2028-01-25");
        assert.equal(addMonths("2026-11-25", 120), "2036-11-25");
    });

    it("goes back with negative months", () => {
        assert.equal(addMonths("2026-11-25", -1), "2026-10-25");
        assert.equal(addMonths("2026-01-15", -1), "2025-12-15");
        assert.equal(addMonths("2026-01-15", -13), "2024-12-15");
        assert.equal(addMonths("2026-01-15", -24), "2024-01-15");
    });

    it("sets a day that is too big to the last day of the target month", () => {
        assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
        assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
        assert.equal(addMonths("2026-03-31", -1), "2026-02-28");
        assert.equal(addMonths("2026-05-31", -1), "2026-04-30");
        assert.equal(addMonths("2028-02-29", 12), "2029-02-28");
        assert.equal(addMonths("2026-08-31", 1), "2026-09-30");
        assert.equal(addMonths("2026-01-31", 2), "2026-03-31");
    });

    it("works at the edges of the years 1 to 9999", () => {
        assert.equal(addMonths("0001-02-28", -1), "0001-01-28");
        assert.equal(addMonths("9999-11-30", 1), "9999-12-30");
    });

    it("throws when the month is out of the years 1 to 9999", () => {
        assert.throws(() => addMonths("0001-01-01", -1), /out of the years 1 to 9999/);
        assert.throws(() => addMonths("9999-12-01", 1), /out of the years 1 to 9999/);
    });

    it("throws on a count of months that is not a whole number", () => {
        for (const months of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            assert.throws(() => addMonths("2026-11-25", months), /invalid count of months/, String(months));
        }
    });

    it("throws on a bad day", () => {
        assert.throws(() => addMonths("2026-02-30", 1), /invalid day "2026-02-30"/);
    });
});
