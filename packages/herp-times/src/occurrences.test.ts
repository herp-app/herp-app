import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { occurrencesInWindow, type DateRangeOccurrence } from "./occurrences.js";
import type { DateRangeValue } from "./dateRange.js";

/**
 * @file Specs of occurrencesInWindow without recurrence. A timed value keeps its moments and shows
 * its local times in the display zone. An all-day value stays on its days in every display zone.
 * An occurrence only comes back when it overlaps the window, and an invalid value gives an empty
 * list. The package test runs this file in three process zones, the results must not change.
 */

/** A window from ISO text. */
function window(start: string, end: string): { start: Date; end: Date } {
    return { start: new Date(start), end: new Date(end) };
}

/** The occurrence with ISO text for the moments, so deepEqual shows a clear diff. */
function plain(occurrence: DateRangeOccurrence): Record<string, unknown> {
    return { ...occurrence, start: occurrence.start.toISOString(), end: occurrence.end.toISOString() };
}

function occurrences(value: DateRangeValue, start: string, end: string, displayZone: string): Record<string, unknown>[] {
    return occurrencesInWindow(value, window(start, end), displayZone).map(plain);
}

/** A wide window around the end of November 2026. */
const WIDE: [string, string] = ["2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z"];

describe("occurrencesInWindow with a timed value", () => {

    it("keeps the moments of the own zone and moves the local texts to the display zone", () => {
        // 07:00 in Tokyo (+09:00) is 22:00 UTC the day before, that is 23:00 in Berlin (+01:00)
        const value = { startLocal: "2026-11-24T07:00", endLocal: "2026-11-24T08:00", timeZone: "Asia/Tokyo" };
        assert.deepEqual(occurrences(value, ...WIDE, "Europe/Berlin"), [{
            start: "2026-11-23T22:00:00.000Z",
            end: "2026-11-23T23:00:00.000Z",
            startLocal: "2026-11-23T23:00",
            endLocal: "2026-11-24T00:00",
            allDay: false,
        }]);
    });

    it("gives the stored local texts when the display zone is the own zone", () => {
        const value = { startLocal: "2026-11-24T07:00:30", endLocal: "2026-11-24T08:00:00", timeZone: "Asia/Tokyo" };
        assert.deepEqual(occurrences(value, ...WIDE, "Asia/Tokyo"), [{
            start: "2026-11-23T22:00:30.000Z",
            end: "2026-11-23T23:00:00.000Z",
            startLocal: "2026-11-24T07:00:30",
            endLocal: "2026-11-24T08:00",
            allDay: false,
        }]);
    });

    it("takes the display zone when the value has no zone", () => {
        const expected = [{
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T09:30:00.000Z",
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:30",
            allDay: false,
        }];
        for (const timeZone of [undefined, null, ""]) {
            const value = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone, allDay: false };
            assert.deepEqual(occurrences(value, ...WIDE, "Europe/Berlin"), expected, String(timeZone));
        }
        // the same value without a zone in another display zone is another moment
        const auckland = occurrences({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30" }, ...WIDE, "Pacific/Auckland");
        assert.equal(auckland[0].start, "2026-11-23T20:00:00.000Z");
        assert.equal(auckland[0].startLocal, "2026-11-24T09:00");
    });

    it("has no recurrenceId without a rule", () => {
        const [occurrence] = occurrencesInWindow({ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "UTC" }, window(...WIDE), "UTC");
        assert.equal("recurrenceId" in occurrence, false);
    });
});

describe("occurrencesInWindow with an all-day value", () => {

    const value = { startLocal: "2026-11-24", endLocal: "2026-11-26", allDay: true };

    it("stays on its days in Berlin, the moments are the day starts in Berlin", () => {
        assert.deepEqual(occurrences(value, ...WIDE, "Europe/Berlin"), [{
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-25T23:00:00.000Z",
            startLocal: "2026-11-24",
            endLocal: "2026-11-26",
            allDay: true,
        }]);
    });

    it("stays on its days in Auckland, the moments are the day starts in Auckland", () => {
        assert.deepEqual(occurrences(value, ...WIDE, "Pacific/Auckland"), [{
            start: "2026-11-23T11:00:00.000Z",
            end: "2026-11-25T11:00:00.000Z",
            startLocal: "2026-11-24",
            endLocal: "2026-11-26",
            allDay: true,
        }]);
    });

    it("drops a zone of the value and uses the display zone", () => {
        const withZone = { ...value, timeZone: "Asia/Tokyo" };
        assert.deepEqual(occurrences(withZone, ...WIDE, "Europe/Berlin"), occurrences(value, ...WIDE, "Europe/Berlin"));
    });

    it("is shown in a window of one of its days in the display zone, but not on the day after", () => {
        // 26.11. in Auckland starts at 2026-11-25T11:00Z, the exclusive end of the value
        assert.equal(occurrences(value, "2026-11-25T11:00:00Z", "2026-11-26T11:00:00Z", "Pacific/Auckland").length, 0);
        assert.equal(occurrences(value, "2026-11-24T11:00:00Z", "2026-11-25T11:00:00Z", "Pacific/Auckland").length, 1);
        // the same UTC window is the 25.11. in Berlin, the second day of the value
        assert.equal(occurrences(value, "2026-11-24T23:00:00Z", "2026-11-25T23:00:00Z", "Europe/Berlin").length, 1);
        assert.equal(occurrences(value, "2026-11-25T23:00:00Z", "2026-11-26T23:00:00Z", "Europe/Berlin").length, 0);
    });
});

describe("occurrencesInWindow window edges", () => {

    // 10:00 to 11:00 in Berlin is 09:00Z to 10:00Z
    const value = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "Europe/Berlin" };

    it("gives nothing when the occurrence ends where the window starts", () => {
        assert.deepEqual(occurrences(value, "2026-11-24T10:00:00Z", "2026-11-24T11:00:00Z", "UTC"), []);
    });

    it("gives nothing when the occurrence starts where the window ends", () => {
        assert.deepEqual(occurrences(value, "2026-11-24T08:00:00Z", "2026-11-24T09:00:00Z", "UTC"), []);
    });

    it("gives the occurrence when it overlaps by one second at either side", () => {
        assert.equal(occurrences(value, "2026-11-24T09:59:59Z", "2026-11-24T11:00:00Z", "UTC").length, 1);
        assert.equal(occurrences(value, "2026-11-24T08:00:00Z", "2026-11-24T09:00:01Z", "UTC").length, 1);
    });

    it("gives the occurrence when the window is inside it or around it", () => {
        assert.equal(occurrences(value, "2026-11-24T09:15:00Z", "2026-11-24T09:45:00Z", "UTC").length, 1);
        assert.equal(occurrences(value, "2026-11-24T00:00:00Z", "2026-11-25T00:00:00Z", "UTC").length, 1);
    });

    it("gives nothing in a turned window that only touches the occurrence", () => {
        assert.deepEqual(occurrences(value, "2026-11-24T10:00:00Z", "2026-11-24T09:00:00Z", "UTC"), []);
    });

    it("throws on a window with an invalid Date and on an invalid display zone", () => {
        assert.throws(() => occurrencesInWindow(value, { start: new Date(Number.NaN), end: new Date() }, "UTC"), /invalid window/);
        assert.throws(() => occurrencesInWindow(value, window(...WIDE), "Mars/X"), /invalid time zone "Mars\/X"/);
    });
});

describe("occurrencesInWindow on time change days", () => {

    it("gives a 23 hour all-day occurrence on the spring day in Berlin", () => {
        const value = { startLocal: "2026-03-29", endLocal: "2026-03-30", allDay: true };
        assert.deepEqual(occurrences(value, "2026-03-01T00:00:00Z", "2026-04-01T00:00:00Z", "Europe/Berlin"), [{
            start: "2026-03-28T23:00:00.000Z",
            end: "2026-03-29T22:00:00.000Z",
            startLocal: "2026-03-29",
            endLocal: "2026-03-30",
            allDay: true,
        }]);
    });

    it("gives a timed occurrence over the spring gap in Berlin with one real hour", () => {
        const value = { startLocal: "2026-03-29T01:30", endLocal: "2026-03-29T03:30", timeZone: "Europe/Berlin" };
        assert.deepEqual(occurrences(value, "2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z", "Europe/Berlin"), [{
            start: "2026-03-29T00:30:00.000Z",
            end: "2026-03-29T01:30:00.000Z",
            startLocal: "2026-03-29T01:30",
            endLocal: "2026-03-29T03:30",
            allDay: false,
        }]);
    });

    it("gives a 25 hour all-day occurrence on the autumn day in Berlin", () => {
        const value = { startLocal: "2026-10-25", endLocal: "2026-10-26", allDay: true };
        assert.deepEqual(occurrences(value, "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z", "Europe/Berlin"), [{
            start: "2026-10-24T22:00:00.000Z",
            end: "2026-10-25T23:00:00.000Z",
            startLocal: "2026-10-25",
            endLocal: "2026-10-26",
            allDay: true,
        }]);
    });

    it("takes the first 02:30 on the autumn day in Berlin", () => {
        // 02:30 is the first one (+02:00), 03:00 is +01:00, so the range has one and a half real hours
        const value = { startLocal: "2026-10-25T02:30", endLocal: "2026-10-25T03:00", timeZone: "Europe/Berlin" };
        assert.deepEqual(occurrences(value, "2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z", "UTC"), [{
            start: "2026-10-25T00:30:00.000Z",
            end: "2026-10-25T02:00:00.000Z",
            startLocal: "2026-10-25T00:30",
            endLocal: "2026-10-25T02:00",
            allDay: false,
        }]);
    });
});

describe("occurrencesInWindow with zero length", () => {

    // in Berlin 02:30 on 29.03. becomes 03:30, which is after 03:00, so the range ends at its start (01:30Z)
    const value = { startLocal: "2026-03-29T02:30", endLocal: "2026-03-29T03:00", timeZone: "Europe/Berlin" };

    it("gives the occurrence with the same start and end", () => {
        assert.deepEqual(occurrences(value, "2026-03-29T00:00:00Z", "2026-03-30T00:00:00Z", "Europe/Berlin"), [{
            start: "2026-03-29T01:30:00.000Z",
            end: "2026-03-29T01:30:00.000Z",
            startLocal: "2026-03-29T03:30",
            endLocal: "2026-03-29T03:30",
            allDay: false,
        }]);
    });

    it("counts it when the window starts at it, but not when the window ends at it", () => {
        assert.equal(occurrences(value, "2026-03-29T01:30:00Z", "2026-03-29T02:00:00Z", "UTC").length, 1);
        assert.equal(occurrences(value, "2026-03-29T01:00:00Z", "2026-03-29T01:30:00Z", "UTC").length, 0);
        assert.equal(occurrences(value, "2026-03-29T01:30:01Z", "2026-03-29T02:00:00Z", "UTC").length, 0);
    });
});

describe("occurrencesInWindow with an invalid value", () => {

    it("gives an empty list and does not throw", () => {
        const bad: unknown[] = [
            null,
            "2026-11-24",
            {},
            { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" },
            { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "Mars/X" },
            { startLocal: "2026-11-24", endLocal: "2026-11-25", timeZone: "UTC" },
            { startLocal: "2026-11-24T10:00", endLocal: "2026-11-25T10:00", allDay: true },
            { startLocal: "2026-11-24", endLocal: "2026-11-24", allDay: true },
            { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", allDay: "yes", timeZone: "UTC" },
        ];
        for (const value of bad) {
            assert.deepEqual(occurrencesInWindow(value as DateRangeValue, window(...WIDE), "Europe/Berlin"), [], JSON.stringify(value));
        }
    });
});
