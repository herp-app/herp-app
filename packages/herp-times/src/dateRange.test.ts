import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
    DATE_RANGE_PROBLEM_CODES,
    addLocalSeconds,
    canonicalTimeZone,
    deriveDateRange,
    localSecondsBetween,
    validateDateRange,
    type DateRangeProblemCode,
} from "./dateRange.js";

/**
 * @file Specs of the dateRange rules: validateDateRange, deriveDateRange, canonicalTimeZone and the
 * local seconds helpers. The package test runs this file three times, with the process zone as is,
 * with TZ=America/Los_Angeles and with TZ=Pacific/Auckland. Every result must be the same in all
 * three runs, because the zone is always the value's zone or an argument.
 */

/** The codes of the problems, in their order. */
function codes(value: unknown, zone?: string): DateRangeProblemCode[] {
    return validateDateRange(value, zone).map((problem) => problem.code);
}

describe("validateDateRange with a time", () => {

    it("accepts a timed range with and without seconds", () => {
        assert.deepEqual(validateDateRange({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" }), []);
        assert.deepEqual(validateDateRange({ startLocal: "2026-11-24T09:00:05", endLocal: "2026-11-24T09:00:06", timeZone: "Europe/Berlin" }), []);
        assert.deepEqual(validateDateRange({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:00:01", timeZone: "UTC", allDay: false }), []);
    });

    it("refuses a local time in another form with a code on the part", () => {
        const bad = ["2026-11-24T9:00", "2026-11-24", "2026-11-24T09:00:5", "2026-11-24 09:00", "2026-11-24T09:00Z", "2026-11-24T09:00:00.000",
            "2026-11-24T24:00", "2026-11-24T09:60", "2026-11-24T09:00:60", "2026-02-30T09:00", "0000-01-01T09:00", 20261124];
        for (const startLocal of bad) {
            const problems = validateDateRange({ startLocal, endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" });
            assert.deepEqual(problems.map((problem) => [problem.code, problem.field]), [["startInvalid", "startLocal"]], String(startLocal));
        }
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T1:30", timeZone: "Europe/Berlin" }), ["endInvalid"]);
    });

    it("needs start and end", () => {
        assert.deepEqual(codes({ timeZone: "Europe/Berlin" }), ["startMissing", "endMissing"]);
        assert.deepEqual(codes({ startLocal: null, endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" }), ["startMissing"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24T10:30", endLocal: undefined, timeZone: "Europe/Berlin" }), ["endMissing"]);
        assert.deepEqual(codes({ startLocal: "", endLocal: "", timeZone: "Europe/Berlin" }), ["startMissing", "endMissing"]);
    });

    it("refuses a value that is no object", () => {
        for (const value of [null, undefined, "2026-11-24", 5, [], [{ startLocal: "2026-11-24T09:00" }]]) {
            assert.deepEqual(codes(value), ["valueInvalid"], JSON.stringify(value));
        }
    });

    it("needs the end after the start on the local times", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:00", timeZone: "Europe/Berlin" }), ["endNotAfterStart"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00:00", endLocal: "2026-11-24T09:00", timeZone: "Europe/Berlin" }), ["endNotAfterStart"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:00:00", timeZone: "Europe/Berlin" }), ["endNotAfterStart"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:59:59", timeZone: "Europe/Berlin" }), ["endNotAfterStart"]);
        assert.deepEqual(codes({ startLocal: "2026-11-25T00:00", endLocal: "2026-11-24T23:00", timeZone: "Europe/Berlin" }), ["endNotAfterStart"]);
        const problem = validateDateRange({ startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" })[0];
        assert.equal(problem.field, "endLocal");
    });

    it("checks the order on the local times, so a range in the daylight saving gap passes", () => {
        // in Berlin 02:30 on 29.03. does not exist, it becomes 03:30, which is after 03:00
        assert.deepEqual(codes({ startLocal: "2026-03-29T02:30", endLocal: "2026-03-29T03:00", timeZone: "Europe/Berlin" }), []);
    });

    it("needs a zone for a timed range, taken from the value or the given zone", () => {
        const value = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30" };
        assert.deepEqual(validateDateRange(value).map((problem) => [problem.code, problem.field]), [["zoneMissing", "timeZone"]]);
        assert.deepEqual(codes({ ...value, timeZone: null }), ["zoneMissing"]);
        assert.deepEqual(codes({ ...value, timeZone: "" }), ["zoneMissing"]);
        assert.deepEqual(codes(value, "Europe/Berlin"), []);
        assert.deepEqual(codes({ ...value, timeZone: "UTC" }, "Mars/Base"), []);
    });

    it("refuses an invalid zone, also when a fallback zone is given", () => {
        const value = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30" };
        for (const timeZone of ["Mars/Base", "+01:00", 1, true]) {
            assert.deepEqual(codes({ ...value, timeZone }), ["zoneInvalid"], String(timeZone));
            assert.deepEqual(codes({ ...value, timeZone }, "Europe/Berlin"), ["zoneInvalid"], String(timeZone));
        }
        assert.deepEqual(codes(value, "Mars/Base"), ["zoneInvalid"]);
    });

    it("refuses an allDay that is not a boolean", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "UTC", allDay: "yes" }), ["allDayInvalid"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "UTC", allDay: null }), []);
    });

    it("gives each problem an English message", () => {
        for (const problem of validateDateRange({ startLocal: "x", endLocal: "y", timeZone: "Mars/Base" })) {
            assert.ok(problem.message.length > 0);
            assert.ok(DATE_RANGE_PROBLEM_CODES.includes(problem.code));
        }
    });
});

describe("validateDateRange all-day", () => {

    it("accepts days with an exclusive end of at least one day later", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true }), []);
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true }), []);
    });

    it("refuses an end on the start day or before it", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-24", allDay: true }), ["endNotAfterStart"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-23", allDay: true }), ["endNotAfterStart"]);
    });

    it("needs days, not local times", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24T00:00", endLocal: "2026-11-25", allDay: true }), ["startInvalid"]);
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-25T00:00", allDay: true }), ["endInvalid"]);
        assert.deepEqual(codes({ startLocal: "2026-2-4", endLocal: "2026-02-31", allDay: true }), ["startInvalid", "endInvalid"]);
    });

    it("ignores a zone, also an invalid one, because it is dropped", () => {
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true, timeZone: "Europe/Berlin" }), []);
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true, timeZone: "Mars/Base" }), []);
        assert.deepEqual(codes({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true }, "Mars/Base"), []);
    });
});

describe("deriveDateRange", () => {

    it("derives a timed range in the zone of the value, with seriesEnd = end", () => {
        const derived = deriveDateRange({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" });
        assert.equal(derived.start.toISOString(), "2026-11-24T08:00:00.000Z");
        assert.equal(derived.end.toISOString(), "2026-11-24T09:30:00.000Z");
        assert.equal(derived.seriesEnd.toISOString(), "2026-11-24T09:30:00.000Z");
        assert.notEqual(derived.seriesEnd, derived.end);
    });

    it("keeps seconds", () => {
        const derived = deriveDateRange({ startLocal: "2026-11-24T09:00:05", endLocal: "2026-11-24T09:00:06", timeZone: "UTC" });
        assert.equal(derived.start.toISOString(), "2026-11-24T09:00:05.000Z");
        assert.equal(derived.end.toISOString(), "2026-11-24T09:00:06.000Z");
    });

    it("takes the given zone when the value has none, and prefers the zone of the value", () => {
        const value = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30" };
        assert.equal(deriveDateRange(value, "America/Los_Angeles").start.toISOString(), "2026-11-24T17:00:00.000Z");
        assert.equal(deriveDateRange({ ...value, timeZone: "Pacific/Auckland" }, "America/Los_Angeles").start.toISOString(), "2026-11-23T20:00:00.000Z");
    });

    it("derives an all-day range as UTC midnight of the days and ignores any zone", () => {
        const derived = deriveDateRange({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true, timeZone: "Pacific/Auckland" }, "America/Los_Angeles");
        assert.equal(derived.start.toISOString(), "2026-11-24T00:00:00.000Z");
        assert.equal(derived.end.toISOString(), "2026-11-25T00:00:00.000Z");
        assert.equal(derived.seriesEnd.toISOString(), "2026-11-25T00:00:00.000Z");
    });

    it("derives an all-day range over a year end", () => {
        const derived = deriveDateRange({ startLocal: "2026-12-31", endLocal: "2027-01-01", allDay: true }, "Pacific/Auckland");
        assert.equal(derived.start.toISOString(), "2026-12-31T00:00:00.000Z");
        assert.equal(derived.end.toISOString(), "2027-01-01T00:00:00.000Z");
    });

    it("keeps the end at least at the start in the daylight saving gap", () => {
        const derived = deriveDateRange({ startLocal: "2026-03-29T02:30", endLocal: "2026-03-29T03:00", timeZone: "Europe/Berlin" });
        // 02:30 does not exist and moves to 03:30 (01:30Z), 03:00 is 01:00Z
        assert.equal(derived.start.toISOString(), "2026-03-29T01:30:00.000Z");
        assert.equal(derived.end.toISOString(), "2026-03-29T01:30:00.000Z");
        assert.equal(derived.seriesEnd.toISOString(), "2026-03-29T01:30:00.000Z");
    });

    it("gives the first moment of a local time that exists twice", () => {
        const derived = deriveDateRange({ startLocal: "2026-10-25T02:30", endLocal: "2026-10-25T04:00", timeZone: "Europe/Berlin" });
        assert.equal(derived.start.toISOString(), "2026-10-25T00:30:00.000Z");
        assert.equal(derived.end.toISOString(), "2026-10-25T03:00:00.000Z");
    });

    it("throws a RangeError that names the problem on an invalid value", () => {
        assert.throws(() => deriveDateRange({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30" }), /zoneMissing/);
        assert.throws(() => deriveDateRange({ startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" }), RangeError);
        assert.throws(() => deriveDateRange({ startLocal: "2026-11-24", endLocal: "2026-11-24", allDay: true }), /endNotAfterStart/);
    });
});

describe("canonicalTimeZone", () => {

    it("gives the canonical spelling of a zone", () => {
        assert.equal(canonicalTimeZone("utc"), "UTC");
        assert.equal(canonicalTimeZone("UTC"), "UTC");
        assert.equal(canonicalTimeZone("europe/berlin"), "Europe/Berlin");
        assert.equal(canonicalTimeZone("Europe/Berlin"), "Europe/Berlin");
        assert.equal(canonicalTimeZone("america/los_angeles"), "America/Los_Angeles");
    });

    it("gives the id of this runtime, which can be an old alias", () => {
        // Node 22 and 24 give the CLDR id, not the IANA name. When a Node upgrade breaks this spec,
        // stored zones change their spelling, so check the widget and the zone filters.
        assert.equal(canonicalTimeZone("Europe/Kyiv"), "Europe/Kiev");
        assert.equal(canonicalTimeZone("Asia/Kolkata"), "Asia/Calcutta");
        assert.equal(canonicalTimeZone("Etc/UTC"), "UTC");
        // an alias and its zone give the same id, so compare zones only through canonicalTimeZone
        assert.equal(canonicalTimeZone("Europe/Kyiv"), canonicalTimeZone("europe/kiev"));
    });

    it("throws on an invalid zone", () => {
        for (const zone of ["Mars/Base", "+01:00", ""]) {
            assert.throws(() => canonicalTimeZone(zone), RangeError, zone);
        }
    });
});

describe("local seconds helpers", () => {

    it("counts the seconds between two local times as wall clock time", () => {
        assert.equal(localSecondsBetween("2026-11-24T09:00", "2026-11-24T10:30"), 5400);
        assert.equal(localSecondsBetween("2026-11-24T09:00:05", "2026-11-24T09:00"), -5);
        // the night of the change to summer time has 24 wall clock hours, not 23
        assert.equal(localSecondsBetween("2026-03-28T12:00", "2026-03-29T12:00"), 86400);
        assert.equal(localSecondsBetween("2026-12-31T23:00", "2027-01-01T01:00"), 7200);
    });

    it("adds seconds to a local time, with seconds only when they are not zero", () => {
        assert.equal(addLocalSeconds("2026-11-24T09:00", 5400), "2026-11-24T10:30");
        assert.equal(addLocalSeconds("2026-11-24T09:00", 5), "2026-11-24T09:00:05");
        assert.equal(addLocalSeconds("2026-11-24T09:00:05", -5), "2026-11-24T09:00");
        assert.equal(addLocalSeconds("2026-12-31T23:30", 3600), "2027-01-01T00:30");
        assert.equal(addLocalSeconds("2028-02-28T23:00", 3600), "2028-02-29T00:00");
        assert.equal(addLocalSeconds("0050-01-01T00:00", 60), "0050-01-01T00:01");
    });

    it("throws on an invalid local time or count", () => {
        assert.throws(() => localSecondsBetween("2026-11-24", "2026-11-24T10:30"), RangeError);
        assert.throws(() => addLocalSeconds("2026-11-24T9:00", 5), RangeError);
        assert.throws(() => addLocalSeconds("2026-11-24T09:00", 1.5), RangeError);
        assert.throws(() => addLocalSeconds("9999-12-31T23:00", 7200), RangeError);
        // the year 0 is no valid local time
        assert.throws(() => addLocalSeconds("0001-01-01T00:00", -1), RangeError);
        // a safe whole number that is too big for a Date
        assert.throws(() => addLocalSeconds("2026-01-01T00:00", 9e15), RangeError);
    });
});
