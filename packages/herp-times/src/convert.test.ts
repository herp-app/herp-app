import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { minutesOfDay, toInstant, toLocal, toEpochMs } from "./convert.js";

/**
 * @file Specs of the conversion between local time in a zone and a moment (instant). They pin the
 * rules for the two time changes (RFC 5545) and the strict input formats. minutesOfDay reads only
 * the wall clock of a local time.
 */

const iso = (value: Date): string => value.toISOString();

describe("toInstant", () => {

    it("turns a local time into the moment in the zone", () => {
        assert.equal(iso(toInstant("2026-11-24T09:00", "Europe/Berlin")), "2026-11-24T08:00:00.000Z");
        assert.equal(iso(toInstant("2026-07-01T09:00:30", "Europe/Berlin")), "2026-07-01T07:00:30.000Z");
    });

    it("moves a local time in the spring gap forward by the gap", () => {
        // 02:30 does not exist in Berlin on this day, it becomes 03:30+02:00
        assert.equal(iso(toInstant("2026-03-29T02:30", "Europe/Berlin")), "2026-03-29T01:30:00.000Z");
    });

    it("takes the first of the two moments in the autumn overlap", () => {
        // 02:30 exists twice in Berlin on this day, the first one is 02:30+02:00
        assert.equal(iso(toInstant("2026-10-25T02:30", "Europe/Berlin")), "2026-10-25T00:30:00.000Z");
    });

    it("works on both sides of Berlin midnight", () => {
        assert.equal(iso(toInstant("2026-03-28T23:30", "Europe/Berlin")), "2026-03-28T22:30:00.000Z");
        assert.equal(iso(toInstant("2026-03-29T00:30", "Europe/Berlin")), "2026-03-28T23:30:00.000Z");
    });

    it("works with 30 and 45 minute offsets and in UTC", () => {
        assert.equal(iso(toInstant("2026-07-01T00:00", "Asia/Kolkata")), "2026-06-30T18:30:00.000Z");
        assert.equal(iso(toInstant("2026-07-01T00:00", "Asia/Kathmandu")), "2026-06-30T18:15:00.000Z");
        assert.equal(iso(toInstant("2026-07-01T00:00", "UTC")), "2026-07-01T00:00:00.000Z");
    });

    it("moves a local time in a 30 minute gap by 30 minutes", () => {
        // Lord Howe Island moves from +10:30 to +11:00 at 02:00
        assert.equal(iso(toInstant("2026-10-04T02:15", "Australia/Lord_Howe")), "2026-10-03T15:45:00.000Z");
    });

    it("throws on a bad local time instead of guessing", () => {
        assert.throws(() => toInstant("2026-03-29", "Europe/Berlin"), /invalid local time "2026-03-29"/);
        assert.throws(() => toInstant("2026-03-29T24:00", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29T09:60", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29T09:00:60", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-02-29T09:00", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29T9:00", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29 09:00", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29T09:00Z", "Europe/Berlin"), /invalid local time/);
        assert.throws(() => toInstant("2026-03-29T09:00:00.000", "Europe/Berlin"), /invalid local time/);
    });

    it("throws on an invalid zone", () => {
        assert.throws(() => toInstant("2026-03-29T09:00", "Mars/X"), /invalid time zone "Mars\/X"/);
    });
});

describe("toLocal", () => {

    it("gives the local time in the zone without seconds when they are zero", () => {
        assert.equal(toLocal(new Date("2026-11-24T08:00:00Z"), "Europe/Berlin"), "2026-11-24T09:00");
    });

    it("keeps seconds when they are not zero and drops milliseconds", () => {
        assert.equal(toLocal(new Date("2026-07-01T07:00:30.999Z"), "Europe/Berlin"), "2026-07-01T09:00:30");
    });

    it("works on both sides of Berlin midnight", () => {
        assert.equal(toLocal(Date.parse("2026-03-28T22:30:00Z"), "Europe/Berlin"), "2026-03-28T23:30");
        assert.equal(toLocal(Date.parse("2026-03-28T23:30:00Z"), "Europe/Berlin"), "2026-03-29T00:30");
    });

    it("shows the jump of the spring change", () => {
        assert.equal(toLocal("2026-03-29T00:59:00Z", "Europe/Berlin"), "2026-03-29T01:59");
        assert.equal(toLocal("2026-03-29T01:00:00Z", "Europe/Berlin"), "2026-03-29T03:00");
    });

    it("shows the same local time twice in the autumn overlap", () => {
        assert.equal(toLocal("2026-10-25T00:30:00Z", "Europe/Berlin"), "2026-10-25T02:30");
        assert.equal(toLocal("2026-10-25T01:30:00Z", "Europe/Berlin"), "2026-10-25T02:30");
    });

    it("works with 30 and 45 minute offsets and in UTC", () => {
        assert.equal(toLocal("2026-06-30T18:30:00Z", "Asia/Kolkata"), "2026-07-01T00:00");
        assert.equal(toLocal("2026-06-30T18:14:00Z", "Asia/Kathmandu"), "2026-06-30T23:59");
        assert.equal(toLocal("2026-06-30T23:59:59Z", "UTC"), "2026-06-30T23:59:59");
    });

    it("takes a Date, epoch milliseconds and ISO text with an offset", () => {
        const expected = "2026-11-24T09:00";
        assert.equal(toLocal(new Date(Date.UTC(2026, 10, 24, 8)), "Europe/Berlin"), expected);
        assert.equal(toLocal(Date.UTC(2026, 10, 24, 8), "Europe/Berlin"), expected);
        assert.equal(toLocal("2026-11-24T08:00:00.000Z", "Europe/Berlin"), expected);
        assert.equal(toLocal("2026-11-24T09:00+01:00", "Europe/Berlin"), expected);
        assert.equal(toLocal("2026-11-24T03:00:00-05:00", "Europe/Berlin"), expected);
    });

    it("throws on a moment it can not read without guessing", () => {
        // text without an offset would depend on the zone of the process
        assert.throws(() => toLocal("2026-11-24T08:00", "Europe/Berlin"), /invalid moment "2026-11-24T08:00"/);
        assert.throws(() => toLocal("2026-11-24", "Europe/Berlin"), /invalid moment/);
        assert.throws(() => toLocal("tomorrow", "Europe/Berlin"), /invalid moment/);
        assert.throws(() => toLocal(new Date(Number.NaN), "Europe/Berlin"), /invalid moment/);
        assert.throws(() => toLocal(Number.POSITIVE_INFINITY, "Europe/Berlin"), /invalid moment/);
    });

    it("throws on an invalid zone", () => {
        assert.throws(() => toLocal(0, "Mars/X"), /invalid time zone "Mars\/X"/);
    });

    it("pads a year below 1000 and throws outside the years 1 to 9999", () => {
        assert.equal(toLocal("0999-12-31T23:00:00Z", "UTC"), "0999-12-31T23:00");
        assert.throws(() => toLocal(Date.parse("-000001-06-01T00:00:00Z"), "UTC"), /out of the years 1 to 9999/);
        assert.throws(() => toLocal(Date.parse("+010000-06-15T12:00:00Z"), "UTC"), /out of the years 1 to 9999/);
    });
});

describe("toInstant and toLocal together", () => {

    const zones = ["Europe/Berlin", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata", "Asia/Kathmandu", "UTC"];

    it("give back the same moment around both Berlin changes", () => {
        const start = Date.parse("2026-03-28T20:00:00Z");
        const autumn = Date.parse("2026-10-24T20:00:00Z");
        for (const zone of zones) {
            for (const base of [start, autumn]) {
                for (let step = 0; step < 4 * 12; step++) {
                    const moment = base + step * 15 * 60 * 1000;
                    const local = toLocal(moment, zone);
                    const back = toInstant(local, zone).getTime();
                    // the second of two equal local times can only come back as the first one
                    const isSecondOfOverlap = back === moment - 60 * 60 * 1000;
                    assert.ok(back === moment || isSecondOfOverlap, `${zone} ${new Date(moment).toISOString()} → ${local}`);
                    assert.equal(toLocal(back, zone), local);
                }
            }
        }
    });

    it("give back the same local time when it exists once", () => {
        for (const local of ["2026-03-29T01:59", "2026-03-29T03:00", "2026-10-25T01:59", "2026-10-25T03:00", "2026-07-01T12:34:56"]) {
            assert.equal(toLocal(toInstant(local, "Europe/Berlin"), "Europe/Berlin"), local);
        }
    });

    it("show a gap time as the time after the gap", () => {
        assert.equal(toLocal(toInstant("2026-03-29T02:30", "Europe/Berlin"), "Europe/Berlin"), "2026-03-29T03:30");
    });
});

describe("toEpochMs", () => {

    it("reads a Date, a number and ISO text with an offset", () => {
        const ms = Date.UTC(2026, 2, 29, 1, 30);
        assert.equal(toEpochMs(new Date(ms)), ms);
        assert.equal(toEpochMs(ms), ms);
        assert.equal(toEpochMs("2026-03-29T01:30Z"), ms);
        assert.equal(toEpochMs("2026-03-29T03:30:00.000+02:00"), ms);
    });

    it("reads a fraction up to nine digits, an offset without colon and a small t and z", () => {
        const ms = Date.UTC(2026, 2, 29, 1, 30);
        assert.equal(toEpochMs("2026-03-29T01:30:00.123456Z"), ms + 123);
        assert.equal(toEpochMs("2026-03-29T01:30:00.123456789Z"), ms + 123);
        assert.equal(toEpochMs("2026-03-29T02:30+0100"), ms);
        assert.equal(toEpochMs("2026-03-29t01:30z"), ms);
        assert.equal(toEpochMs("2028-02-29T00:00Z"), Date.UTC(2028, 1, 29));
    });

    it("refuses text with more around the ISO text", () => {
        // Date.parse reads the extended year "+002026", but only four digit years are allowed
        for (const text of ["x2026-03-29T01:30Z", "2026-03-29T01:30Zx", " 2026-03-29T01:30Z", "2026-03-29T01:30Z ", "+002026-03-29T01:30Z", "-000001-06-01T00:00Z"]) {
            assert.throws(() => toEpochMs(text), /herp-times: invalid moment/, text);
        }
    });

    it("refuses ISO text with a day or a time that does not exist instead of rolling it over", () => {
        for (const text of ["2026-02-30T00:00Z", "2026-04-31T00:00Z", "2026-02-29T00:00Z", "2026-13-01T00:00Z", "2026-00-10T00:00Z", "2026-03-00T00:00Z", "0000-01-01T00:00Z", "2026-03-29T24:00Z", "2026-03-29T23:60Z", "2026-03-29T23:59:60Z"]) {
            assert.throws(() => toEpochMs(text), /herp-times: invalid moment/, text);
        }
        assert.throws(() => toLocal("2026-02-30T00:00Z", "UTC"), /invalid moment/);
    });

    it("refuses a number outside the range of Date", () => {
        assert.equal(toEpochMs(8.64e15), 8.64e15);
        assert.equal(toEpochMs(-8.64e15), -8.64e15);
        for (const ms of [8.64e15 + 1, -8.64e15 - 1, 1e16, -1e16]) {
            assert.throws(() => toEpochMs(ms), /herp-times: invalid moment/, String(ms));
            assert.throws(() => toLocal(ms, "UTC"), /herp-times: invalid moment/, String(ms));
        }
    });
});

describe("toLocal with milliseconds", () => {

    it("gives the form without seconds when the second is zero and only milliseconds are left", () => {
        assert.equal(toLocal(Date.UTC(2026, 6, 1, 7, 0, 0, 500), "Europe/Berlin"), "2026-07-01T09:00");
    });
});

describe("minutesOfDay", () => {

    it("gives the wall clock minutes since local midnight", () => {
        assert.equal(minutesOfDay("2026-11-24T00:00"), 0);
        assert.equal(minutesOfDay("2026-11-24T09:00"), 540);
        assert.equal(minutesOfDay("2026-11-24T13:45"), 825);
        assert.equal(minutesOfDay("2026-11-24T23:59"), 1439);
    });

    it("counts the seconds as a part of a minute", () => {
        assert.equal(minutesOfDay("2026-11-24T13:45:30"), 825.5);
        assert.equal(minutesOfDay("2026-11-24T13:45:00"), 825);
        assert.equal(minutesOfDay("2026-11-24T23:59:59"), 1439 + 59 / 60);
    });

    it("reads the wall clock only, a time change day is a normal day", () => {
        // in Berlin 03:00 on 29.03. is only two hours after midnight, but the wall clock says 180
        assert.equal(minutesOfDay("2026-03-29T03:00"), 180);
        assert.equal(minutesOfDay("2026-10-25T02:30"), 150);
    });

    it("throws on a bad local time", () => {
        for (const local of ["2026-11-24", "2026-11-24T9:00", "2026-11-24T24:00", "2026-11-24T09:60", "2026-02-30T09:00", "2026-11-24T09:00Z", ""]) {
            assert.throws(() => minutesOfDay(local), /invalid local time/, local);
        }
    });
});
