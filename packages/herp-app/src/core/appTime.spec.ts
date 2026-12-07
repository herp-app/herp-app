import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { createAppTime } from "../index.js";

/**
 * @file Specs of `createAppTime`, the object `app.time()` gives. It has the zone already set and
 * gives today, the bounds of a day, local time and instants, and formatted text in that zone. Each
 * function takes another zone as the last argument. The clock can be injected. The moments are
 * on both sides of midnight in Berlin, so a run with TZ=America/Los_Angeles catches a function that
 * uses the zone of the process.
 */

/** 00:30 in Berlin on 2026-03-29, still 2026-03-28 in UTC and in Los Angeles. */
const AFTER_BERLIN_MIDNIGHT = Date.parse("2026-03-28T23:30:00Z");
/** 23:30 in Berlin on 2026-03-28. */
const BEFORE_BERLIN_MIDNIGHT = Date.parse("2026-03-28T22:30:00Z");

describe("createAppTime", () => {

    afterEach(() => {
        jest.useRealTimers();
    });

    it("gives today in its zone from the injected clock", () => {
        const time = createAppTime("Europe/Berlin", { now: () => AFTER_BERLIN_MIDNIGHT });
        expect(time.today()).toBe("2026-03-29");
        expect(createAppTime("Europe/Berlin", { now: () => BEFORE_BERLIN_MIDNIGHT }).today()).toBe("2026-03-28");
    });

    it("gives today in another zone when one is given", () => {
        const time = createAppTime("Europe/Berlin", { now: () => AFTER_BERLIN_MIDNIGHT });
        expect(time.today("America/Los_Angeles")).toBe("2026-03-28");
        expect(time.today("UTC")).toBe("2026-03-28");
    });

    it("asks the clock on every call", () => {
        let now = BEFORE_BERLIN_MIDNIGHT;
        const time = createAppTime("Europe/Berlin", { now: () => now });
        expect(time.today()).toBe("2026-03-28");
        now = AFTER_BERLIN_MIDNIGHT;
        expect(time.today()).toBe("2026-03-29");
    });

    it("uses the real clock without an injected one", () => {
        jest.useFakeTimers({ now: AFTER_BERLIN_MIDNIGHT });
        expect(createAppTime("Europe/Berlin").today()).toBe("2026-03-29");
    });

    it("tells its zone and where the zone comes from", () => {
        const time = createAppTime("Europe/Berlin", { source: "fallback" });
        expect(time.zone).toBe("Europe/Berlin");
        expect(time.source).toBe("fallback");
        expect(createAppTime("UTC").source).toBe("tenant");
    });

    it("refuses an invalid zone", () => {
        expect(() => createAppTime("Mars/Olympus")).toThrow(RangeError);
        expect(() => createAppTime("")).toThrow(RangeError);
    });

    it("gives the bounds of a day in its zone, also a day with 23 hours", () => {
        const time = createAppTime("Europe/Berlin");
        const bounds = time.dayBounds("2026-03-29");
        expect(bounds.start.toISOString()).toBe("2026-03-28T23:00:00.000Z");
        expect(bounds.end.toISOString()).toBe("2026-03-29T22:00:00.000Z");

        const utc = time.dayBounds("2026-03-29", "UTC");
        expect(utc.start.toISOString()).toBe("2026-03-29T00:00:00.000Z");
        expect(utc.end.toISOString()).toBe("2026-03-30T00:00:00.000Z");
    });

    it("turns a local time into an instant in its zone", () => {
        const time = createAppTime("Europe/Berlin");
        // 02:30 does not exist on this day in Berlin, it moves forward by the gap
        expect(time.toInstant("2026-03-29T02:30").toISOString()).toBe("2026-03-29T01:30:00.000Z");
        expect(time.toInstant("2026-03-29T02:30", "America/Los_Angeles").toISOString()).toBe("2026-03-29T09:30:00.000Z");
    });

    it("turns an instant into the local time of its zone", () => {
        const time = createAppTime("Europe/Berlin");
        expect(time.toLocal("2026-03-28T23:30:00Z")).toBe("2026-03-29T00:30");
        expect(time.toLocal(new Date(AFTER_BERLIN_MIDNIGHT))).toBe("2026-03-29T00:30");
        expect(time.toLocal(AFTER_BERLIN_MIDNIGHT, "America/Los_Angeles")).toBe("2026-03-28T16:30");
    });

    it("formats an instant in its zone with a pattern or Intl options", () => {
        const time = createAppTime("Europe/Berlin");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, "dd.MM.yyyy HH:mm")).toBe("29.03.2026 00:30");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, "dd.MM.yyyy HH:mm", undefined, "America/Los_Angeles")).toBe("28.03.2026 16:30");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, { day: "numeric", month: "long" }, "de-DE")).toBe("29. März");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, { day: "numeric", month: "long" }, "de-DE", "America/Los_Angeles")).toBe("28. März");
    });

    it("formats with en-US when no locale is given", () => {
        const time = createAppTime("Europe/Berlin");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, { month: "long" })).toBe("March");
        expect(time.format(AFTER_BERLIN_MIDNIGHT, "EEEE")).toBe("Sunday");
    });
});
