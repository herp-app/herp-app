import type { IDateRangeValue } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    firstProblem,
    fromPicker,
    inclusiveEndDay,
    newRange,
    pickerValue,
    rangeText,
    secondsOf,
    toStored,
    withAllDay,
    withEnd,
    setLocalSeconds,
    withStart,
    withZone,
    zoneOptions,
} from "./dateRangeEdit";

/**
 * @file Specs of the edit rules of the dateRange input widget. They are pure functions on the local
 * times, so no zone of the process may change a result. Run them also under
 * TZ=America/Los_Angeles and TZ=Pacific/Auckland (web test:tz). A new value starts one hour long in
 * the display zone, or one day long for all day. Moving the start keeps the duration. A zone change
 * keeps the wall time. All day drops the zone and keeps the days, back to timed it starts at 09:00
 * for one hour. The widget writes only startLocal, endLocal, allDay and timeZone. Without seconds
 * in the widget a moved end drops its seconds too, the picker could not show them.
 */

const TIMED: IDateRangeValue = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: "Europe/Berlin" };
const ALL_DAY: IDateRangeValue = { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true };

describe("newRange", () => {
    it("starts a timed value one hour long in the display zone", () => {
        expect(newRange("2026-11-24T14:30", false, "America/New_York")).toEqual({
            startLocal: "2026-11-24T14:30", endLocal: "2026-11-24T15:30", timeZone: "America/New_York",
        });
    });

    it("starts an all-day value one day long without a zone", () => {
        expect(newRange("2026-12-31", true, "Europe/Berlin")).toEqual({ startLocal: "2026-12-31", endLocal: "2027-01-01", allDay: true });
    });
});

describe("withStart", () => {
    it("keeps the duration of a timed value", () => {
        expect(withStart(TIMED, "2026-11-25T11:00", "Europe/Berlin")).toEqual({
            startLocal: "2026-11-25T11:00", endLocal: "2026-11-25T12:30", timeZone: "Europe/Berlin",
        });
    });

    it("keeps the wall clock duration over the change to summer time", () => {
        const night = { startLocal: "2026-03-28T22:00", endLocal: "2026-03-29T04:00", timeZone: "Europe/Berlin" };
        expect(withStart(night, "2026-03-29T01:00", "Europe/Berlin").endLocal).toBe("2026-03-29T07:00");
    });

    it("keeps the days of an all-day value", () => {
        expect(withStart(ALL_DAY, "2026-12-30", "Europe/Berlin")).toEqual({ startLocal: "2026-12-30", endLocal: "2027-01-02", allDay: true });
    });

    it("keeps a negative duration, so the error stays visible", () => {
        const wrong = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" };
        expect(withStart(wrong, "2026-11-24T12:00", "UTC").endLocal).toBe("2026-11-24T11:00");
    });

    it("starts a new value when there is none yet", () => {
        expect(withStart(null, "2026-11-24T08:15", "Asia/Tokyo")).toEqual({
            startLocal: "2026-11-24T08:15", endLocal: "2026-11-24T09:15", timeZone: "Asia/Tokyo",
        });
    });

    it("starts again one hour long when the stored end is no local time", () => {
        const broken = { startLocal: "2026-11-24T09:00", endLocal: "garbage", timeZone: "UTC" };
        expect(withStart(broken, "2026-11-24T10:00", "UTC").endLocal).toBe("2026-11-24T11:00");
    });

    it("keeps the zone of a broken timed value when it starts again", () => {
        const broken = { startLocal: "2026-11-24T09:00", endLocal: "", timeZone: "Asia/Tokyo" };
        expect(withStart(broken, "2026-11-24T10:00", "Europe/Berlin")).toEqual({
            startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "Asia/Tokyo",
        });
    });

    it("starts again one day long when a stored all-day end is no day", () => {
        const broken = { startLocal: "2026-11-24", endLocal: "2026-11-25T10:00", allDay: true };
        expect(withStart(broken, "2026-11-26", "UTC")).toEqual({ startLocal: "2026-11-26", endLocal: "2026-11-27", allDay: true });
    });

    it("drops the seconds of the moved end when seconds are off", () => {
        const withSecondsStored = { startLocal: "2026-11-24T09:00:10", endLocal: "2026-11-24T10:30", timeZone: "UTC" };
        expect(withStart(withSecondsStored, "2026-11-24T09:15", "UTC", false).endLocal).toBe("2026-11-24T10:44");
        expect(withStart(withSecondsStored, "2026-11-24T09:15", "UTC", true).endLocal).toBe("2026-11-24T10:44:50");
    });
});

describe("withEnd and inclusiveEndDay", () => {
    it("sets the end of a timed value", () => {
        expect(withEnd(TIMED, "2026-11-24T18:00")).toEqual({ ...TIMED, endLocal: "2026-11-24T18:00" });
    });

    it("writes the day after the picked last day of an all-day value", () => {
        expect(withEnd(ALL_DAY, "2026-12-31")).toEqual({ ...ALL_DAY, endLocal: "2027-01-01" });
    });

    it("shows the last day of an all-day value, the end is exclusive", () => {
        expect(inclusiveEndDay(ALL_DAY)).toBe("2026-11-26");
        expect(inclusiveEndDay({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true })).toBe("2026-11-24");
    });

    it("has no last day for a timed value or a broken end", () => {
        expect(inclusiveEndDay(TIMED)).toBeNull();
        expect(inclusiveEndDay({ startLocal: "2026-11-24", endLocal: "", allDay: true })).toBeNull();
    });
});

describe("withAllDay", () => {
    it("drops the zone and keeps the days of a timed value", () => {
        const next = withAllDay(TIMED, true, "Europe/Berlin");
        expect(next).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
        expect(Object.keys(next)).not.toContain("timeZone");
    });

    it("keeps every day a timed value touches", () => {
        const days = { startLocal: "2026-11-24T09:00", endLocal: "2026-11-26T10:00", timeZone: "UTC" };
        expect(withAllDay(days, true, "UTC")).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true });
    });

    it("does not add the next day when a timed value ends at midnight", () => {
        const evening = { startLocal: "2026-11-24T22:00", endLocal: "2026-11-25T00:00", timeZone: "UTC" };
        expect(withAllDay(evening, true, "UTC")).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
    });

    it("gives at least one day when the timed end is before the start", () => {
        const wrong = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-20T09:00", timeZone: "UTC" };
        expect(withAllDay(wrong, true, "UTC")).toEqual({ startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true });
    });

    it("starts a timed value at 09:00 for one hour in the display zone", () => {
        expect(withAllDay(ALL_DAY, false, "America/Los_Angeles")).toEqual({
            startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "America/Los_Angeles",
        });
    });

    it("changes nothing when the state stays", () => {
        expect(withAllDay(TIMED, false, "UTC")).toBe(TIMED);
        expect(withAllDay(ALL_DAY, true, "UTC")).toBe(ALL_DAY);
    });
});

describe("withZone", () => {
    it("keeps the wall time", () => {
        expect(withZone(TIMED, "Asia/Tokyo")).toEqual({ ...TIMED, timeZone: "Asia/Tokyo" });
    });
});

describe("seconds", () => {
    it("shows the picker the minute of a local time", () => {
        expect(pickerValue("2026-11-24T09:00:30")).toBe("2026-11-24T09:00");
        expect(pickerValue("2026-11-24T09:00")).toBe("2026-11-24T09:00");
        expect(pickerValue(undefined)).toBeNull();
    });

    it("keeps the stored seconds when the picker changes the minute and seconds are on", () => {
        expect(fromPicker("2026-11-24T09:05", "2026-11-24T09:00:30", true)).toBe("2026-11-24T09:05:30");
        expect(fromPicker("2026-11-24T09:05", "2026-11-24T09:00", true)).toBe("2026-11-24T09:05");
    });

    it("drops the seconds when the picker changes the minute and seconds are off", () => {
        expect(fromPicker("2026-11-24T09:05", "2026-11-24T09:00:30", false)).toBe("2026-11-24T09:05");
    });

    it("reads and sets the seconds of a local time", () => {
        expect(secondsOf("2026-11-24T09:00:07")).toBe(7);
        expect(secondsOf("2026-11-24T09:00")).toBe(0);
        expect(setLocalSeconds("2026-11-24T09:00", 45)).toBe("2026-11-24T09:00:45");
        expect(setLocalSeconds("2026-11-24T09:00:45", 0)).toBe("2026-11-24T09:00");
    });
});

describe("toStored", () => {
    it("writes only the local times, all day and the zone", () => {
        const fromServer = { ...TIMED, start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z", seriesEnd: "2026-11-24T09:30:00.000Z" };
        expect(toStored(fromServer)).toEqual(TIMED);
    });

    it("writes allDay only when true and no zone for all day", () => {
        expect(toStored({ ...ALL_DAY, timeZone: "Europe/Berlin" })).toEqual(ALL_DAY);
        expect(toStored({ ...TIMED, allDay: false })).toEqual(TIMED);
    });
});

describe("firstProblem", () => {
    it("gives the first problem of herp-times with its code", () => {
        const wrong = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" };
        expect(firstProblem(wrong, "UTC")).toMatchObject({ code: "endNotAfterStart", field: "endLocal", message: "The end must be after the start" });
    });

    it("gives nothing for a valid value or no value", () => {
        expect(firstProblem(TIMED, "UTC")).toBeUndefined();
        expect(firstProblem(null, "UTC")).toBeUndefined();
    });
});

describe("rangeText", () => {
    it("shows a timed value in the display zone", () => {
        expect(rangeText(TIMED, "America/New_York", "en-GB")).toBe("24 Nov 2026, 03:00–04:30");
    });

    it("never moves the days of an all-day value", () => {
        expect(rangeText(ALL_DAY, "Pacific/Auckland", "en-GB")).toBe("24–26 Nov 2026");
    });

    it("shows the local times as they are when the value is not valid", () => {
        const wrong = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" };
        expect(rangeText(wrong, "UTC", "en-GB")).toBe("2026-11-24T10:00 – 2026-11-24T09:00");
        expect(rangeText(null, "UTC", "en-GB")).toBe("");
    });
});

describe("zoneOptions", () => {
    it("lists the zones once and sorted, with UTC, the display zone and the stored zone", () => {
        const options = zoneOptions("Europe/Berlin", "Etc/GMT+5");
        expect(options).toContain("UTC");
        expect(options).toContain("Europe/Berlin");
        expect(options).toContain("Etc/GMT+5");
        expect(new Set(options).size).toBe(options.length);
        expect([...options].sort()).toEqual(options);
    });
});
