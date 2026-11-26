import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dayBounds, todayIn } from "./day.js";

/**
 * @file Specs of calendar days in a zone: which day it is now, and where a day starts and ends.
 * The moments sit on both sides of midnight in the zone, so the runs under other process zones
 * really prove that nothing reads the zone of the process.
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
