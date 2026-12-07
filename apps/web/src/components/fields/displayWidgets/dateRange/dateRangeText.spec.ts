import type { IDateRangeValue } from "herp-types";
import { describe, expect, it } from "vitest";
import { dateOnlyPattern, dateRangeText, eventZoneText } from "./dateRangeText";

/**
 * @file Specs of the texts of a date range: the range in the display zone, the range in its own
 * zone for the tooltip, and the date-only pattern of an all-day value. They never use the zone of
 * the process, so run them also under TZ=America/Los_Angeles and TZ=Pacific/Auckland.
 */

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";
const LOS_ANGELES = "America/Los_Angeles";
const AUCKLAND = "Pacific/Auckland";

/** 09:00 to 10:30 on 24.11.2026 in Berlin, with the derived moments the server stores. */
const TIMED: IDateRangeValue = {
    startLocal: "2026-11-24T09:00",
    endLocal: "2026-11-24T10:30",
    timeZone: BERLIN,
    start: "2026-11-24T08:00:00.000Z",
    end: "2026-11-24T09:30:00.000Z",
    seriesEnd: "2026-11-24T09:30:00.000Z",
};

/** The one day 24.11.2026. The end is exclusive. */
const ONE_DAY: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true };

/** The days 24. to 26.11.2026. */
const THREE_DAYS: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true };

describe("dateRangeText without a pattern", () => {
    it("shows a timed range in the display zone and shortens the same day", () => {
        expect(dateRangeText(TIMED, { displayZone: BERLIN, locale: "de-DE" })).toBe("24.11.2026, 09:00–10:30 Uhr");
        expect(dateRangeText(TIMED, { displayZone: NEW_YORK, locale: "de-DE" })).toBe("24.11.2026, 03:00–04:30 Uhr");
    });

    it("reads the local times in the event zone, not in the stored moments", () => {
        // the stored moments are wrong on purpose, the local times and the zone are the truth
        const stale = { ...TIMED, start: "2000-01-01T00:00:00.000Z", end: "2000-01-01T01:00:00.000Z" };
        expect(dateRangeText(stale, { displayZone: BERLIN, locale: "de-DE" })).toBe("24.11.2026, 09:00–10:30 Uhr");
    });

    it("never converts an all-day value, whatever the display zone", () => {
        for (const zone of [LOS_ANGELES, AUCKLAND, "UTC"]) {
            expect(dateRangeText(ONE_DAY, { displayZone: zone, locale: "de-DE" })).toBe("24.11.2026");
            expect(dateRangeText(THREE_DAYS, { displayZone: zone, locale: "de-DE" })).toBe("24.–26.11.2026");
        }
    });

    it("drops a zone on an all-day value", () => {
        const withZone = { ...ONE_DAY, timeZone: AUCKLAND };
        expect(dateRangeText(withZone, { displayZone: LOS_ANGELES, locale: "de-DE" })).toBe("24.11.2026");
    });

    it("gives an empty text for no value", () => {
        for (const value of [undefined, null, "", {}, { endLocal: "2026-11-24T10:30" }, { startLocal: "", endLocal: "2026-11-24T10:30" }, 5]) {
            expect(dateRangeText(value, { displayZone: BERLIN, locale: "de-DE" })).toBe("");
        }
    });

    it("shows the local texts of a broken value instead of hiding it", () => {
        const broken = { startLocal: "2026-11-24T09:00", endLocal: "soon", timeZone: BERLIN };
        expect(dateRangeText(broken, { displayZone: BERLIN, locale: "de-DE" })).toBe("2026-11-24T09:00 – soon");
        expect(dateRangeText({ startLocal: "2026-11-24T09:00" }, { displayZone: BERLIN, locale: "de-DE" })).toBe("2026-11-24T09:00");
    });
});

describe("dateRangeText with a pattern", () => {
    it("formats both ends with the pattern in the display zone", () => {
        expect(dateRangeText(TIMED, { displayZone: NEW_YORK, locale: "de-DE", pattern: "dd.MM.yyyy HH:mm" }))
            .toBe("24.11.2026 03:00 – 24.11.2026 04:30");
    });

    it("cuts the time off the pattern for an all-day value", () => {
        expect(dateRangeText(THREE_DAYS, { displayZone: AUCKLAND, locale: "de-DE", pattern: "dd.MM.yyyy HH:mm" }))
            .toBe("24.11.2026 – 26.11.2026");
        expect(dateRangeText(ONE_DAY, { displayZone: LOS_ANGELES, locale: "de-DE", pattern: "yyyy-MM-dd, HH:mm" }))
            .toBe("2026-11-24");
    });

    it("uses the date fallback pattern when the pattern has no date part", () => {
        expect(dateRangeText(THREE_DAYS, { displayZone: BERLIN, locale: "de-DE", pattern: "HH:mm", datePattern: "dd.MM.yyyy" }))
            .toBe("24.11.2026 – 26.11.2026");
    });

    it("falls back to the locale range text for a bad pattern", () => {
        expect(dateRangeText(TIMED, { displayZone: BERLIN, locale: "de-DE", pattern: "Q" })).toBe("24.11.2026, 09:00–10:30 Uhr");
        expect(dateRangeText(THREE_DAYS, { displayZone: BERLIN, locale: "de-DE", pattern: "Q" })).toBe("24.–26.11.2026");
    });

    it("keeps the times of a value that is not all-day", () => {
        // allDay false is a timed value like a missing allDay
        expect(dateRangeText({ ...TIMED, allDay: false }, { displayZone: NEW_YORK, locale: "de-DE", pattern: "dd.MM.yyyy HH:mm" }))
            .toBe("24.11.2026 03:00 – 24.11.2026 04:30");
    });

    it("ignores an empty pattern", () => {
        expect(dateRangeText(TIMED, { displayZone: BERLIN, locale: "de-DE", pattern: "" })).toBe("24.11.2026, 09:00–10:30 Uhr");
    });
});

describe("eventZoneText", () => {
    it("shows the range in its own zone with the zone name when the zones differ", () => {
        expect(eventZoneText(TIMED, { displayZone: NEW_YORK, locale: "de-DE" })).toBe("24.11.2026, 09:00–10:30 Uhr (Europe/Berlin)");
    });

    it("uses the pattern in the event zone too", () => {
        expect(eventZoneText(TIMED, { displayZone: NEW_YORK, locale: "de-DE", pattern: "dd.MM.yyyy HH:mm" }))
            .toBe("24.11.2026 09:00 – 24.11.2026 10:30 (Europe/Berlin)");
    });

    it("gives nothing when the zones are the same", () => {
        expect(eventZoneText(TIMED, { displayZone: BERLIN, locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText({ ...TIMED, timeZone: "Etc/UTC" }, { displayZone: "UTC", locale: "de-DE" })).toBeUndefined();
        // the display zone is compared in its canonical name too
        expect(eventZoneText(TIMED, { displayZone: "europe/berlin", locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText({ ...TIMED, timeZone: "UTC" }, { displayZone: "Etc/UTC", locale: "de-DE" })).toBeUndefined();
    });

    it("gives nothing for an all-day value, a value without zone, a broken value or no value", () => {
        expect(eventZoneText({ ...ONE_DAY, timeZone: BERLIN }, { displayZone: NEW_YORK, locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText({ ...TIMED, timeZone: undefined }, { displayZone: NEW_YORK, locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText({ ...TIMED, timeZone: "Mars/Base" }, { displayZone: NEW_YORK, locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText({ ...TIMED, endLocal: "soon" }, { displayZone: NEW_YORK, locale: "de-DE" })).toBeUndefined();
        expect(eventZoneText(undefined, { displayZone: NEW_YORK, locale: "de-DE" })).toBeUndefined();
    });
});

describe("dateOnlyPattern", () => {
    it("cuts the pattern at its first time token", () => {
        expect(dateOnlyPattern("dd.MM.yyyy HH:mm")).toBe("dd.MM.yyyy");
        expect(dateOnlyPattern("yyyy-MM-dd, hh:mm a")).toBe("yyyy-MM-dd");
        expect(dateOnlyPattern("EEE dd.MM. HH:mm:ss")).toBe("EEE dd.MM.");
        expect(dateOnlyPattern("dd.MM.yyyy 'at' HH:mm")).toBe("dd.MM.yyyy");
    });

    it("keeps a pattern without time and quoted letters", () => {
        expect(dateOnlyPattern("dd.MM.yyyy")).toBe("dd.MM.yyyy");
        expect(dateOnlyPattern("'Week of' dd.MM.")).toBe("'Week of' dd.MM.");
    });

    it("gives undefined when no date part is left", () => {
        expect(dateOnlyPattern("HH:mm")).toBeUndefined();
        expect(dateOnlyPattern("'at' HH:mm")).toBeUndefined();
        // letters in quoted text are no date tokens
        expect(dateOnlyPattern("'day' - HH:mm")).toBeUndefined();
        expect(dateOnlyPattern("")).toBeUndefined();
    });
});
